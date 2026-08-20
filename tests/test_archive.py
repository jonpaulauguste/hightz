"""Tests for the past-season archive import.

The one that matters is `test_player_key_separates_seasons`. FPL reassigns
element ids every summer, so joining history on `element` alone stitches two
unrelated careers together — and the rolling "form" features built on top would
be confidently wrong rather than obviously broken.
"""

import pandas as pd
import pytest

from src.ingestion import archive
from src.ingestion.database import table_columns


def archive_rows(**overrides) -> pd.DataFrame:
    """Two rows shaped like the archive's merged_gw.csv."""
    base = {
        "name": ["A Player", "B Player"],
        "position": ["GK", "MID"],
        "team": ["Arsenal", "Man City"],
        "element": [1, 2],
        "fixture": [10, 10],
        "round": [1, 1],
        "minutes": [90, 45],
        "total_points": [6, 2],
        "was_home": [True, False],
        "unknown_column": ["x", "y"],
    }
    return pd.DataFrame({**base, **overrides})


def test_player_key_separates_seasons():
    """The same element id in two seasons must not collapse into one player."""
    assert archive.player_key("2023-24", 100) != archive.player_key("2024-25", 100)


def test_player_key_is_stable_across_runs():
    """Ids are derived, not generated, so a re-import does not renumber anyone."""
    assert archive.player_key("2024-25", 7) == archive.player_key("2024-25", 7)


def test_goalkeepers_are_renamed_to_the_project_convention(db):
    frame = archive.normalise(
        archive_rows(), "2024-25", table_columns(db, "player_gameweek_history")
    )
    assert frame["position"].tolist() == ["GKP", "MID"]


def test_unknown_columns_are_dropped(db):
    """The table is the contract; an archive column we do not model is ignored."""
    frame = archive.normalise(
        archive_rows(), "2024-25", table_columns(db, "player_gameweek_history")
    )
    assert "unknown_column" not in frame.columns
    assert "season" in frame.columns


def test_booleans_become_integers(db):
    frame = archive.normalise(
        archive_rows(), "2024-25", table_columns(db, "player_gameweek_history")
    )
    assert frame["was_home"].tolist() == [1, 0]


def test_repeated_rows_are_dropped(db):
    """The archive repeats a handful of rows verbatim; the key must stay unique."""
    doubled = pd.concat([archive_rows(), archive_rows()], ignore_index=True)
    frame = archive.normalise(doubled, "2024-25", table_columns(db, "player_gameweek_history"))

    assert len(frame) == 2
    assert not frame.duplicated(["season", "element", "fixture"]).any()


def test_missing_columns_are_left_absent_not_zero(db):
    """Seasons before a stat existed must not claim the stat was zero."""
    frame = archive.normalise(
        archive_rows(), "2022-23", table_columns(db, "player_gameweek_history")
    )
    assert "defensive_contribution" not in frame.columns


def test_import_writes_rows_that_survive_a_re_import(db, tmp_path, monkeypatch):
    """Re-running the import must not duplicate anything."""
    path = tmp_path / "2024-25.csv"
    archive_rows().to_csv(path, index=False)
    monkeypatch.setattr(archive, "download_season", lambda season, refresh=False: path)

    first = archive.import_season(db, "2024-25")
    second = archive.import_season(db, "2024-25")

    stored = db.execute("SELECT COUNT(*) FROM player_gameweek_history").fetchone()[0]
    assert (first, second, stored) == (2, 2, 2)


def test_cached_season_is_not_downloaded_again(tmp_path, monkeypatch):
    """A completed season never changes, so the cache is authoritative."""
    monkeypatch.setattr(archive, "ARCHIVE_DIR", tmp_path)
    (tmp_path / "2024-25.csv").write_text("name\n")

    def explode(*args, **kwargs):
        raise AssertionError("hit the network for a cached season")

    monkeypatch.setattr(archive.requests, "get", explode)

    assert archive.download_season("2024-25") == tmp_path / "2024-25.csv"


def test_refresh_forces_a_download(tmp_path, monkeypatch):
    monkeypatch.setattr(archive, "ARCHIVE_DIR", tmp_path)
    (tmp_path / "2024-25.csv").write_text("stale\n")

    class Response:
        content = b"fresh\n"

        def raise_for_status(self):
            return None

    monkeypatch.setattr(archive.requests, "get", lambda url, timeout: Response())

    path = archive.download_season("2024-25", refresh=True)
    assert path.read_text() == "fresh\n"


@pytest.mark.parametrize("season", archive.SEASONS)
def test_every_configured_season_is_complete(season):
    """Only finished seasons belong here — the live pipeline owns the current one."""
    assert season < "2026-27"
