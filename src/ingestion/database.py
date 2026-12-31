"""SQLite storage for the FPL pipeline.

Why raw sqlite3 and hand-written SQL rather than pandas' df.to_sql()?
    to_sql(if_exists="replace") drops the table and recreates it, throwing away
    primary keys, indexes and foreign keys. to_sql(if_exists="append") duplicates
    rows on every re-run. Neither is what a repeatable pipeline needs.

Instead we create the schema once from schema.sql, then upsert with
INSERT OR REPLACE, so running the pipeline twice leaves the database identical
to running it once. That property — idempotence — is what makes a scheduled
job safe to retry.
"""

from __future__ import annotations

import logging
import re
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pandas as pd

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
SCHEMA_PATH = Path(__file__).resolve().parent / "schema.sql"

# "A manager can still pick a team for this gameweek": the one definition every
# projection starts from. Asking for unfinished gameweeks is not the same thing.
# A gameweek stays unfinished for days after its deadline, and projecting from it
# put last week's captain under next week's countdown. With no next deadline (the
# season is over) every gameweek passes. Fill in {event} with a column name.
STILL_TO_PICK = "{event} >= COALESCE((SELECT id FROM gameweeks WHERE is_next = 1), 0)"

# SQLite cannot parameterise a table or column name, so those have to be
# formatted into the statement. Every value still goes through a `?` binding —
# the interpolation here is identifiers only, and this pattern is what keeps
# it that way.
#
# Today every identifier is a literal in our own code. That is a fact about
# the current callers, not a property of the function, and the day someone
# passes a name through from a config file or a CLI flag it stops being true
# silently. Checking makes it fail loudly instead.
IDENTIFIER = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _identifier(name: str) -> str:
    """Return `name` if it is a bare SQL identifier, else raise.

    Args:
        name: Table or column name destined for a statement.

    Returns:
        The name, unchanged.

    Raises:
        ValueError: if it is anything other than letters, digits and
            underscores — which is everything an injection needs.
    """
    if not IDENTIFIER.match(name):
        raise ValueError(f"Not a valid SQL identifier: {name!r}")
    return name


@contextmanager
def connect(db_path: Path = DEFAULT_DB_PATH) -> Iterator[sqlite3.Connection]:
    """Open a SQLite connection with sane defaults, committing on clean exit.

    A context manager guarantees the connection is closed even if the caller
    raises — the same reason you use `with open(...)` instead of open/close.

    Args:
        db_path: Path to the database file. Created if it does not exist.

    Yields:
        An open connection. Committed on success, rolled back on exception.
    """
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)

    # Off by default in SQLite for backwards compatibility. Without it, the
    # REFERENCES clauses in schema.sql are documentation only.
    conn.execute("PRAGMA foreign_keys = ON")

    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def create_schema(conn: sqlite3.Connection) -> None:
    """Create all tables and indexes if they do not already exist.

    Safe to call on every run — every statement in schema.sql uses
    IF NOT EXISTS.

    Args:
        conn: An open connection.
    """
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    _add_missing_columns(conn)
    logger.debug("Schema ensured at %s", SCHEMA_PATH)


# Columns added to schema.sql after a table existed. CREATE TABLE IF NOT EXISTS
# leaves an existing table alone, so a database made before the column was
# added gets it here instead — without it the pipeline would silently drop the
# field, since only columns the table has are written.
ADDED_COLUMNS = {
    "players": [
        ("penalties_order", "INTEGER"),
        ("direct_freekicks_order", "INTEGER"),
        ("corners_and_indirect_freekicks_order", "INTEGER"),
        ("price_change_percent", "REAL"),
        ("price_change_projected", "REAL"),
        ("price_change_likelihood", "INTEGER"),
        ("price_change_locked_until", "TEXT"),
        ("price_change_calibrating", "INTEGER"),
    ]
}


def _add_missing_columns(conn: sqlite3.Connection) -> None:
    """ALTER existing tables to carry columns added since they were created."""
    for table, columns in ADDED_COLUMNS.items():
        present = set(table_columns(conn, table))
        for name, sql_type in columns:
            if name not in present:
                conn.execute(
                    f"ALTER TABLE {_identifier(table)} ADD COLUMN {_identifier(name)} {sql_type}"
                )
                logger.info("%s: added column %s", table, name)


def table_columns(conn: sqlite3.Connection, table: str) -> list[str]:
    """Return the column names of a table, in declaration order.

    The transform layer uses this to decide which fields to keep, which means
    schema.sql is the single source of truth — add a column there and the
    pipeline picks it up with no Python changes.

    Args:
        conn: An open connection.
        table: Table name.

    Returns:
        Column names.

    Raises:
        ValueError: if the table does not exist.
    """
    rows = conn.execute(f"PRAGMA table_info({_identifier(table)})").fetchall()
    if not rows:
        raise ValueError(f"Table {table!r} does not exist — was create_schema() called?")
    return [row[1] for row in rows]


def upsert(conn: sqlite3.Connection, table: str, df: pd.DataFrame) -> int:
    """Insert or replace every row of a DataFrame into a table.

    INSERT OR REPLACE matches on the table's PRIMARY KEY: an existing row with
    the same key is replaced, a new key is inserted. That makes the whole
    pipeline safe to re-run.

    Args:
        conn: An open connection.
        table: Target table name.
        df: Rows to write. Columns must all exist in the table.

    Returns:
        Number of rows written.

    Raises:
        ValueError: if df contains a column the table does not have.
    """
    if df.empty:
        logger.debug("%s: nothing to write", table)
        return 0

    known = set(table_columns(conn, table))
    unknown = sorted(set(df.columns) - known)
    if unknown:
        raise ValueError(f"{table}: DataFrame has columns not in the table: {unknown}")

    columns = [_identifier(column) for column in df.columns]
    placeholders = ", ".join("?" for _ in columns)
    column_list = ", ".join(columns)
    sql = f"INSERT OR REPLACE INTO {_identifier(table)} ({column_list}) VALUES ({placeholders})"

    # SQLite cannot bind numpy scalars or pandas NA. Converting to plain Python
    # objects first — and NaN/NaT to None so they land as SQL NULL.
    records = df.astype(object).where(pd.notna(df), None).to_numpy().tolist()

    # executemany batches the whole thing into one statement preparation
    # instead of re-parsing the SQL for every row.
    conn.executemany(sql, records)

    logger.info("%s: wrote %d rows", table, len(records))
    return len(records)


def row_counts(conn: sqlite3.Connection) -> dict[str, int]:
    """Count rows in every table, for a post-run summary.

    Args:
        conn: An open connection.

    Returns:
        Mapping of table name to row count.
    """
    tables = [
        row[0]
        for row in conn.execute(
            "SELECT name FROM sqlite_master "
            "WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
    ]
    return {t: conn.execute(f"SELECT COUNT(*) FROM {_identifier(t)}").fetchone()[0] for t in tables}
