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


def _load_schedule(conn, bootstrap, fixtures) -> pd.DataFrame:
    """Gameweeks and fixtures into the test database; returns the players frame."""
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
    return pd.read_sql(
        "SELECT p.*, t.short_name AS team FROM players p LEFT JOIN teams t ON t.id = p.team_id",
        conn,
    )


@pytest.fixture
def scout_says(monkeypatch):
    """Stand in for the scout's projection with known per-fixture numbers.

    The scout's own model is tested in test_scout.py; what add_projection owns
    is mapping its fixtures onto gameweeks and applying availability.
    """

    def install(rows: list[dict]) -> None:
        frame = pd.DataFrame(rows, columns=["player_key", "round", "xp"])
        monkeypatch.setattr("scripts.scout.project", lambda conn, horizon: (frame, pd.DataFrame()))

    return install


def _upcoming(conn) -> list[int]:
    return [r[0] for r in conn.execute("SELECT id FROM gameweeks WHERE finished = 0 ORDER BY id")]


def test_projection_is_the_scouts_expected_points(populated_db, bootstrap, fixtures, scout_says):
    with sqlite3.connect(populated_db) as conn:
        players = _load_schedule(conn, bootstrap, fixtures)
        upcoming = _upcoming(conn)
        scout_says([{"player_key": 1, "round": upcoming[0], "xp": 6.4}])
        projected = export_data.add_projection(players, conn)

    haaland = projected[projected["id"] == 1].iloc[0]
    assert len(haaland["proj"]) == len(upcoming)
    assert haaland["proj"][0] == pytest.approx(6.4)


def test_a_double_gameweek_is_summed_and_a_blank_is_zero(
    populated_db, bootstrap, fixtures, scout_says
):
    with sqlite3.connect(populated_db) as conn:
        players = _load_schedule(conn, bootstrap, fixtures)
        upcoming = _upcoming(conn)
        assert len(upcoming) >= 2, "fixture data needs two upcoming gameweeks"
        scout_says(
            [
                {"player_key": 1, "round": upcoming[0], "xp": 3.0},
                {"player_key": 1, "round": upcoming[0], "xp": 2.5},
            ]
        )
        projected = export_data.add_projection(players, conn)

    haaland = projected[projected["id"] == 1].iloc[0]
    assert haaland["proj"][0] == pytest.approx(5.5)
    assert haaland["proj"][1] == 0


def test_projection_is_zero_for_unavailable_players(populated_db, bootstrap, fixtures, scout_says):
    """A flagged player with no chance percentage should project nothing."""
    with sqlite3.connect(populated_db) as conn:
        players = _load_schedule(conn, bootstrap, fixtures)
        scout_says([{"player_key": 1, "round": _upcoming(conn)[0], "xp": 6.4}])
        players.loc[players["id"] == 1, ["status", "chance_of_playing_next_round"]] = ["i", None]
        projected = export_data.add_projection(players, conn)

    assert sum(projected[projected["id"] == 1].iloc[0]["proj"]) == 0


def test_projection_halves_for_a_fifty_percent_doubt(populated_db, bootstrap, fixtures, scout_says):
    with sqlite3.connect(populated_db) as conn:
        players = _load_schedule(conn, bootstrap, fixtures)
        scout_says([{"player_key": 1, "round": _upcoming(conn)[0], "xp": 6.4}])
        players.loc[players["id"] == 1, ["status", "chance_of_playing_next_round"]] = ["d", 50]
        projected = export_data.add_projection(players, conn)

    assert projected[projected["id"] == 1].iloc[0]["proj"][0] == pytest.approx(3.2)


def test_the_real_scout_runs_against_a_small_database(populated_db, bootstrap, fixtures):
    """No stub: the export must survive the real model on thin data."""
    with sqlite3.connect(populated_db) as conn:
        players = _load_schedule(conn, bootstrap, fixtures)
        projected = export_data.add_projection(players, conn)

    assert all(isinstance(proj, list) for proj in projected["proj"])
    assert all(value >= 0 for proj in projected["proj"] for value in proj)


def test_projection_starts_at_the_next_deadline_during_a_live_gameweek(
    populated_db, bootstrap, fixtures, scout_says
):
    """A gameweek under way is unfinished but past its deadline: skip it.

    The planner labels proj[0] as the next deadline's gameweek, so a live
    gameweek left in would shift every number one column early.
    """
    with sqlite3.connect(populated_db) as conn:
        players = _load_schedule(conn, bootstrap, fixtures)
        live, following = _upcoming(conn)[:2]
        conn.execute("UPDATE gameweeks SET is_current = 0, is_next = 0")
        conn.execute("UPDATE gameweeks SET is_current = 1 WHERE id = ?", (live,))
        conn.execute("UPDATE gameweeks SET is_next = 1 WHERE id = ?", (following,))
        scout_says(
            [
                {"player_key": 1, "round": live, "xp": 9.0},
                {"player_key": 1, "round": following, "xp": 4.0},
            ]
        )
        projected = export_data.add_projection(players, conn)

    assert projected[projected["id"] == 1].iloc[0]["proj"][0] == pytest.approx(4.0)


def test_price_watch_carries_fpls_own_figures(tmp_path, bootstrap, populated_db):
    """FPL's progress, projection and lock survive the trip from API to export."""
    first, *rest = bootstrap["elements"]
    first |= {
        "price_change_percent": "-126.4",
        "price_change_projections": [
            {"offset": 0, "projected_percent": "-127.3", "likelihood": -5},
            {"offset": 1, "projected_percent": "-145.8", "likelihood": -5},
        ],
        "price_change_locked_until": None,
        "price_change_calibrating": False,
    }
    for other in rest:
        other |= {
            "price_change_percent": "0.0",
            "price_change_projections": [],
            "price_change_locked_until": "2027-01-03T17:00:06Z",
            "price_change_calibrating": True,
        }
    with database.connect(populated_db) as conn:
        columns = database.table_columns(conn, "players")
        database.upsert(conn, "players", transform.players_frame(bootstrap, columns))
        export_data.write_price_watch(conn)

    text = (tmp_path / "exports" / "price_watch.json").read_text()
    assert "NaN" not in text
    official = json.loads(text)["official"]
    keys = official["players"]["keys"]
    rows = {row[0]: dict(zip(keys, row, strict=True)) for row in official["players"]["rows"]}
    mover = rows.pop(first["id"])
    assert (mover["progress"], mover["projected"], mover["likelihood"]) == (-126.4, -127.3, -5)
    assert mover["locked_until"] is None
    assert mover["calibrating"] is False
    for other in rows.values():
        assert (other["projected"], other["likelihood"]) == (0, 0)
        assert other["locked_until"] == "2027-01-03T17:00:06Z"
        assert other["calibrating"] is True


@pytest.mark.parametrize(
    ("pulled", "change"),
    [
        ("2026-12-31T21:05:43+00:00", "2027-01-01T00:00:00+00:00"),
        # British Summer Time: midnight in London is 23:00 UTC.
        ("2026-09-10T21:05:43+00:00", "2026-09-10T23:00:00+00:00"),
    ],
)
def test_next_price_change_is_midnight_in_london(populated_db, pulled, change):
    with database.connect(populated_db) as conn:
        conn.execute("UPDATE players SET price_change_percent = 0, snapshot_at = ?", (pulled,))
        assert export_data.official_prices(conn)["deadlines"] == [change]


def test_no_official_prices_when_fpl_sends_none(populated_db):
    with database.connect(populated_db) as conn:
        assert export_data.official_prices(conn) is None
