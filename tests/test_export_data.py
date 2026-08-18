"""Tests for the git-committable exports.

The snapshot export is the only irreplaceable output of the pipeline — the FPL
API never serves historical transfer counts — so these tests focus on the one
failure that cannot be undone: losing a sample.
"""

import sqlite3
from datetime import UTC, datetime, timedelta

import pandas as pd
import pytest

from scripts import export_data
from src.ingestion import database, transform


@pytest.fixture
def populated_db(tmp_path, bootstrap, monkeypatch):
    """A database with players loaded, and exports pointed at a temp dir."""
    db_path = tmp_path / "test.db"
    with database.connect(db_path) as conn:
        database.create_schema(conn)
        database.upsert(
            conn, "teams", transform.teams_frame(bootstrap, database.table_columns(conn, "teams"))
        )
        database.upsert(
            conn,
            "players",
            transform.players_frame(bootstrap, database.table_columns(conn, "players")),
        )

    monkeypatch.setattr(export_data, "SNAPSHOT_DIR", tmp_path / "snapshots")
    monkeypatch.setattr(export_data, "EXPORT_DIR", tmp_path / "exports")
    monkeypatch.setattr(export_data, "PROJECT_ROOT", tmp_path)
    return db_path


def freeze_clock(monkeypatch, stamp):
    """Pin export_data's clock to a fixed instant.

    Defined as a factory rather than a class inside a loop, so the returned
    class binds its own stamp instead of closing over a loop variable.
    """

    class FrozenClock(datetime):
        @classmethod
        def now(cls, tz=None) -> datetime:
            return stamp

    monkeypatch.setattr(export_data, "datetime", FrozenClock)


def read_snapshot(tmp_path):
    """Read the single snapshot file written into the temp dir."""
    files = list((tmp_path / "snapshots").glob("*.csv"))
    assert len(files) == 1
    return pd.read_csv(files[0])


def test_snapshot_writes_a_row_per_player(populated_db, tmp_path):
    with sqlite3.connect(populated_db) as conn:
        export_data.write_snapshot(conn)

    df = read_snapshot(tmp_path)
    assert len(df) == 2
    assert "captured_at" in df.columns
    assert set(df["id"]) == {1, 2}


def test_two_runs_in_the_same_hour_both_survive(populated_db, tmp_path, monkeypatch):
    """The regression this file exists for.

    A manual run and a scheduled run landing in the same hour are two genuine
    samples. An earlier version deduped by hour and destroyed one of them.
    """
    base = datetime(2026, 8, 18, 15, 7, 1, tzinfo=UTC)

    for offset_minutes in (0, 6):
        freeze_clock(monkeypatch, base + timedelta(minutes=offset_minutes))
        with sqlite3.connect(populated_db) as conn:
            export_data.write_snapshot(conn)

    df = read_snapshot(tmp_path)
    assert df["captured_at"].nunique() == 2, "both samples in the same hour must be kept"
    assert len(df) == 4


def test_identical_timestamp_is_replaced_not_duplicated(populated_db, tmp_path, monkeypatch):
    """A true re-run of the same instant should stay idempotent."""
    freeze_clock(monkeypatch, datetime(2026, 8, 18, 15, 7, 1, tzinfo=UTC))
    for _ in range(3):
        with sqlite3.connect(populated_db) as conn:
            export_data.write_snapshot(conn)

    df = read_snapshot(tmp_path)
    assert len(df) == 2
    assert df["captured_at"].nunique() == 1


def test_snapshot_is_sorted_by_time(populated_db, tmp_path, monkeypatch):
    base = datetime(2026, 8, 18, 15, 0, 0, tzinfo=UTC)
    for offset in (60, 0):  # deliberately written out of order
        freeze_clock(monkeypatch, base + timedelta(minutes=offset))
        with sqlite3.connect(populated_db) as conn:
            export_data.write_snapshot(conn)

    df = read_snapshot(tmp_path)
    assert df["captured_at"].is_monotonic_increasing


def test_full_export_writes_every_table(populated_db, tmp_path):
    with sqlite3.connect(populated_db) as conn:
        paths = export_data.write_exports(conn)

    names = {p.stem for p in paths}
    assert names == {"players", "teams", "fixtures", "gameweeks", "player_gameweeks"}
    assert len(pd.read_csv(tmp_path / "exports" / "players.csv")) == 2
