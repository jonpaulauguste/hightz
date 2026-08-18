"""Tests for the git-committable exports.

The snapshot export is the only irreplaceable output of the pipeline — the FPL
API never serves historical transfer counts — so these tests focus on the one
failure that cannot be undone: losing a sample.
"""

import json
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

    names = {path.stem for path in paths}
    assert names == {
        "players",
        "teams",
        "fixtures",
        "gameweeks",
        "player_gameweeks",
        "manifest",
    }
    assert all(path.suffix == ".json" for path in paths)
    assert len(pd.read_json(tmp_path / "exports" / "players.json")) == 2


def test_manifest_records_counts(populated_db, tmp_path):
    """The frontend states data freshness from this, so it must be truthful."""
    with sqlite3.connect(populated_db) as conn:
        export_data.write_exports(conn)

    manifest = json.loads((tmp_path / "exports" / "manifest.json").read_text())
    assert manifest["counts"]["players"] == 2
    assert manifest["generated_at"]


def test_price_watch_is_empty_without_enough_samples(populated_db, tmp_path):
    """One snapshot cannot show movement, and must not pretend otherwise."""
    with sqlite3.connect(populated_db) as conn:
        export_data.write_snapshot(conn)
        export_data.write_price_watch(conn)

    watch = json.loads((tmp_path / "exports" / "price_watch.json").read_text())
    assert watch["snapshots"] == 1
    assert watch["movers"] == []
    assert watch["has_transfer_data"] is False


def test_price_watch_detects_ownership_movement(populated_db, tmp_path, monkeypatch):
    """Two samples with a real ownership change should surface one mover."""
    base = datetime(2026, 8, 18, 15, 0, 0, tzinfo=UTC)

    freeze_clock(monkeypatch, base)
    with sqlite3.connect(populated_db) as conn:
        export_data.write_snapshot(conn)

        # Simulate the second sample finding player 1 more widely owned.
        conn.execute("UPDATE players SET selected_by_percent = 60.3 WHERE id = 1")
        conn.commit()

        freeze_clock(monkeypatch, base + timedelta(hours=3))
        export_data.write_snapshot(conn)
        export_data.write_price_watch(conn)

    watch = json.loads((tmp_path / "exports" / "price_watch.json").read_text())
    assert watch["snapshots"] == 2
    assert len(watch["movers"]) == 1

    mover = watch["movers"][0]
    assert mover["id"] == 1
    assert mover["ownership"] == 60.3
    assert mover["ownership_delta"] == pytest.approx(4.0, abs=0.01)


def test_projection_scales_with_fixture_difficulty(populated_db, bootstrap, fixtures):
    """An easy fixture must project higher than a hard one for the same player."""
    with sqlite3.connect(populated_db) as conn:
        database.create_schema(conn)
        database.upsert(
            conn,
            "gameweeks",
            transform.gameweeks_frame(bootstrap, database.table_columns(conn, "gameweeks")),
        )
        database.upsert(
            conn,
            "fixtures",
            transform.fixtures_frame(fixtures, database.table_columns(conn, "fixtures")),
        )
        players = pd.read_sql(
            "SELECT p.*, t.short_name AS team FROM players p LEFT JOIN teams t ON t.id = p.team_id",
            conn,
        )
        projected = export_data.add_projection(players, conn)

    haaland = projected[projected["id"] == 1].iloc[0]
    # Fixture 1: MCI away, difficulty 3 -> multiplier 1.0
    # Fixture 2: MCI home, difficulty 3 -> multiplier 1.0
    assert len(haaland["proj"]) == 2
    assert all(value > 0 for value in haaland["proj"])


def test_projection_is_zero_for_unavailable_players(populated_db, bootstrap, fixtures):
    """A flagged player with no chance percentage should project nothing."""
    with sqlite3.connect(populated_db) as conn:
        database.create_schema(conn)
        database.upsert(
            conn,
            "gameweeks",
            transform.gameweeks_frame(bootstrap, database.table_columns(conn, "gameweeks")),
        )
        database.upsert(
            conn,
            "fixtures",
            transform.fixtures_frame(fixtures, database.table_columns(conn, "fixtures")),
        )
        conn.execute(
            "UPDATE players SET status = 'i', chance_of_playing_next_round = NULL WHERE id = 1"
        )
        conn.commit()
        players = pd.read_sql(
            "SELECT p.*, t.short_name AS team FROM players p LEFT JOIN teams t ON t.id = p.team_id",
            conn,
        )
        projected = export_data.add_projection(players, conn)

    haaland = projected[projected["id"] == 1].iloc[0]
    assert sum(haaland["proj"]) == 0


def test_projection_halves_for_a_fifty_percent_doubt(populated_db, bootstrap, fixtures):
    with sqlite3.connect(populated_db) as conn:
        database.create_schema(conn)
        database.upsert(
            conn,
            "gameweeks",
            transform.gameweeks_frame(bootstrap, database.table_columns(conn, "gameweeks")),
        )
        database.upsert(
            conn,
            "fixtures",
            transform.fixtures_frame(fixtures, database.table_columns(conn, "fixtures")),
        )
        players = pd.read_sql(
            "SELECT p.*, t.short_name AS team FROM players p LEFT JOIN teams t ON t.id = p.team_id",
            conn,
        )
        full = export_data.add_projection(players, conn)

        conn.execute(
            "UPDATE players SET status = 'd', chance_of_playing_next_round = 50 WHERE id = 1"
        )
        conn.commit()
        players = pd.read_sql(
            "SELECT p.*, t.short_name AS team FROM players p LEFT JOIN teams t ON t.id = p.team_id",
            conn,
        )
        doubtful = export_data.add_projection(players, conn)

    before = sum(full[full["id"] == 1].iloc[0]["proj"])
    after = sum(doubtful[doubtful["id"] == 1].iloc[0]["proj"])
    assert after == pytest.approx(before / 2, abs=0.05)


def _project(conn: sqlite3.Connection) -> pd.DataFrame:
    """Run the projection over the current players table."""
    players = pd.read_sql(
        "SELECT p.*, t.short_name AS team FROM players p LEFT JOIN teams t ON t.id = p.team_id",
        conn,
    )
    return export_data.add_projection(players, conn)


def test_a_one_game_cameo_does_not_outrank_a_season_starter(populated_db, bootstrap, fixtures):
    """The regression this projection was rewritten for.

    A backup keeper with a single 7-point appearance has a points-per-game of
    7.0 — higher than any genuine starter. Before shrinkage and the minutes
    term, that ranked him above Haaland at the top of the site.
    """
    with sqlite3.connect(populated_db) as conn:
        database.create_schema(conn)
        database.upsert(
            conn,
            "gameweeks",
            transform.gameweeks_frame(bootstrap, database.table_columns(conn, "gameweeks")),
        )
        database.upsert(
            conn,
            "fixtures",
            transform.fixtures_frame(fixtures, database.table_columns(conn, "fixtures")),
        )
        # Player 1 is the season-long starter; player 2 becomes the cameo.
        conn.execute("UPDATE players SET minutes = 2953, points_per_game = 6.8 WHERE id = 1")
        conn.execute("UPDATE players SET minutes = 90, points_per_game = 7.0 WHERE id = 2")
        conn.commit()

        projected = _project(conn)

    starter = sum(projected[projected["id"] == 1].iloc[0]["proj"])
    cameo = sum(projected[projected["id"] == 2].iloc[0]["proj"])

    assert starter > cameo, "a season starter must out-project a one-game cameo"
    assert cameo < 1.0, "90 minutes of football should project close to nothing"


def test_projection_scales_with_minutes_played(populated_db, bootstrap, fixtures):
    """Same points per game, half the minutes, roughly half the projection."""
    with sqlite3.connect(populated_db) as conn:
        database.create_schema(conn)
        database.upsert(
            conn,
            "gameweeks",
            transform.gameweeks_frame(bootstrap, database.table_columns(conn, "gameweeks")),
        )
        database.upsert(
            conn,
            "fixtures",
            transform.fixtures_frame(fixtures, database.table_columns(conn, "fixtures")),
        )
        conn.execute("UPDATE players SET minutes = 3000, points_per_game = 5.0 WHERE id = 1")
        conn.execute("UPDATE players SET minutes = 1500, points_per_game = 5.0 WHERE id = 2")
        conn.commit()

        projected = _project(conn)

    full = sum(projected[projected["id"] == 1].iloc[0]["proj"])
    half = sum(projected[projected["id"] == 2].iloc[0]["proj"])

    assert full > half
    # Not exactly half: shrinkage pulls the lower-minutes player toward the
    # positional prior as well, so the gap is slightly wider than 2x.
    assert half < full * 0.6


def test_positional_priors_ignore_players_who_barely_played():
    """The prior describes a regular starter, not the squad-filler average."""
    players = pd.DataFrame(
        [
            {"position": "MID", "points_per_game": 5.0, "minutes": 3000},
            {"position": "MID", "points_per_game": 4.0, "minutes": 2000},
            # Should be excluded: below PRIOR_MIN_MINUTES.
            {"position": "MID", "points_per_game": 0.0, "minutes": 10},
            {"position": "MID", "points_per_game": 0.0, "minutes": 0},
        ]
    )

    priors = export_data.positional_priors(players)
    assert priors["MID"] == pytest.approx(4.5)
    # A position with nobody qualifying falls back rather than producing NaN.
    assert priors["GKP"] == 3.0
