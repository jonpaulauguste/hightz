"""Tests for the SQLite storage layer."""

import sqlite3

import pandas as pd
import pytest

from src.ingestion import database, transform


def test_schema_creates_all_tables(db):
    counts = database.row_counts(db)
    assert set(counts) == {
        "teams",
        "gameweeks",
        "players",
        "fixtures",
        "player_gameweeks",
        "player_gameweek_history",
        "player_seasons",
    }
    assert all(count == 0 for count in counts.values())


def test_create_schema_is_idempotent(db):
    """Runs on every pull, so it must be safe to call repeatedly."""
    database.create_schema(db)
    database.create_schema(db)
    assert "teams" in database.row_counts(db)


def test_an_older_database_gains_columns_added_since():
    """A table made before a column existed gets it, rather than silently dropping the field."""
    conn = sqlite3.connect(":memory:")
    database.create_schema(conn)
    # Wind the table back to before the columns were added.
    for name, _ in database.ADDED_COLUMNS["players"]:
        conn.execute(f"ALTER TABLE players DROP COLUMN {name}")
    assert "penalties_order" not in database.table_columns(conn, "players")

    database.create_schema(conn)

    columns = database.table_columns(conn, "players")
    for name, _ in database.ADDED_COLUMNS["players"]:
        assert name in columns


def test_upsert_writes_rows(db, bootstrap):
    df = transform.teams_frame(bootstrap, database.table_columns(db, "teams"))
    assert database.upsert(db, "teams", df) == 2
    assert database.row_counts(db)["teams"] == 2


def test_upsert_is_idempotent(db, bootstrap):
    """The property that makes a scheduled pipeline safe to retry."""
    df = transform.teams_frame(bootstrap, database.table_columns(db, "teams"))
    database.upsert(db, "teams", df)
    database.upsert(db, "teams", df)
    assert database.row_counts(db)["teams"] == 2


def test_upsert_updates_existing_row(db, bootstrap):
    """A price change should overwrite, not duplicate."""
    columns = database.table_columns(db, "players")
    database.upsert(
        db,
        "teams",
        transform.teams_frame(bootstrap, database.table_columns(db, "teams")),
    )
    database.upsert(db, "players", transform.players_frame(bootstrap, columns))

    bootstrap["elements"][0]["now_cost"] = 155
    database.upsert(db, "players", transform.players_frame(bootstrap, columns))

    assert database.row_counts(db)["players"] == 2
    price = db.execute("SELECT price FROM players WHERE id = 1").fetchone()[0]
    assert price == 15.5


def test_upsert_empty_frame_is_a_noop(db):
    assert database.upsert(db, "players", pd.DataFrame()) == 0


def test_upsert_rejects_unknown_columns(db):
    df = pd.DataFrame({"id": [1], "nonsense": ["x"]})
    with pytest.raises(ValueError, match="not in the table"):
        database.upsert(db, "teams", df)


def test_nulls_are_stored_as_sql_null(db, bootstrap):
    """NaN must land as NULL, or every downstream query gets it wrong."""
    database.upsert(
        db,
        "teams",
        transform.teams_frame(bootstrap, database.table_columns(db, "teams")),
    )
    database.upsert(
        db,
        "players",
        transform.players_frame(bootstrap, database.table_columns(db, "players")),
    )

    row = db.execute("SELECT chance_of_playing_next_round FROM players WHERE id = 1").fetchone()
    assert row[0] is None

    row = db.execute("SELECT chance_of_playing_next_round FROM players WHERE id = 2").fetchone()
    assert row[0] == 75


def test_foreign_keys_are_enforced(db):
    """A player on a team that does not exist should be rejected."""
    df = pd.DataFrame([{"id": 99, "web_name": "Ghost", "team_id": 999, "snapshot_at": "now"}])
    with pytest.raises(Exception, match="FOREIGN KEY"):
        database.upsert(db, "players", df)


def test_table_columns_rejects_unknown_table(db):
    with pytest.raises(ValueError, match="does not exist"):
        database.table_columns(db, "not_a_table")


def test_double_gameweek_gives_two_rows(db, bootstrap, fixtures, element_summary):
    """Both halves of a double gameweek must be kept.

    The composite key is (player_id, fixture_id), not (player_id, round), so two
    fixtures in the same gameweek produce two rows rather than overwriting.
    """
    # Insert order matters — fixtures reference gameweeks, players reference teams.
    database.upsert(
        db,
        "teams",
        transform.teams_frame(bootstrap, database.table_columns(db, "teams")),
    )
    database.upsert(
        db,
        "gameweeks",
        transform.gameweeks_frame(bootstrap, database.table_columns(db, "gameweeks")),
    )
    database.upsert(
        db,
        "players",
        transform.players_frame(bootstrap, database.table_columns(db, "players")),
    )
    database.upsert(
        db,
        "fixtures",
        transform.fixtures_frame(fixtures, database.table_columns(db, "fixtures")),
    )

    second = dict(element_summary["history"][0], fixture=2, round=1, total_points=5)
    element_summary["history"].append(second)

    columns = database.table_columns(db, "player_gameweeks")
    database.upsert(
        db,
        "player_gameweeks",
        transform.player_gameweeks_frame(1, element_summary, columns),
    )

    assert database.row_counts(db)["player_gameweeks"] == 2


def test_a_hostile_table_name_is_refused(db):
    """Identifiers are formatted into SQL, so they have to be checked.

    Values are always bound with `?`. Table and column names cannot be, and
    SQLite will happily execute whatever is spliced in — so the guard is what
    stands between a future caller passing a name through from config and a
    dropped table.
    """
    with pytest.raises(ValueError, match="valid SQL identifier"):
        database.table_columns(db, "players; DROP TABLE players")


def test_a_hostile_column_name_is_refused(db):
    frame = pd.DataFrame({"id) VALUES (1); DROP TABLE teams; --": [1]})

    with pytest.raises(ValueError):
        database.upsert(db, "teams", frame)


def test_values_are_bound_not_formatted(db):
    """A quote in a value must be stored, not executed."""
    hostile = "'); DROP TABLE teams; --"
    database.upsert(
        db,
        "teams",
        pd.DataFrame([{"id": 1, "name": hostile, "short_name": "XX"}]),
    )

    stored = db.execute("SELECT name FROM teams WHERE id = 1").fetchone()[0]
    assert stored == hostile
    assert db.execute("SELECT COUNT(*) FROM teams").fetchone()[0] == 1
