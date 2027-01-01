"""Import per-gameweek history for completed seasons.

**Why this exists.** The FPL API publishes per-gameweek history only for the
season in progress. Before the first gameweek finishes there is literally
nothing to train on, and even in April there is one season of it. A minutes
model built on that is fitting noise.

The gap is filled by an MIT-licensed community archive that has recorded the
same endpoints, season by season, since 2016-17:
https://github.com/vaastav/Fantasy-Premier-League

**What is deliberately *not* done here.** These rows are not merged into
`player_gameweeks`. They live in their own table because they are second-hand
and because FPL reassigns element ids every summer — `element` 100 in 2023-24
and `element` 100 in 2024-25 are different footballers. Anything that groups by
player must group by season *and* element, which `player_key()` encodes.

Only seasons from 2022-23 are imported. Earlier files exist but predate the
expected-goals columns, and the EDA already found xG is exactly zero before
2022-23 — importing them would add rows whose most valuable features are all
null, which is worse than not having the rows.
"""

from __future__ import annotations

import logging
import sqlite3
from pathlib import Path

import pandas as pd
import requests

from src.ingestion.database import PROJECT_ROOT, table_columns, upsert

logger = logging.getLogger(__name__)

ARCHIVE_BASE = "https://raw.githubusercontent.com/vaastav/Fantasy-Premier-League/master/data"

# Completed seasons with the modern column set. The season in progress is not
# listed: the live pipeline pulls that straight from the API, and importing it
# here as well would give every current gameweek two sources of truth.
SEASONS = ("2022-23", "2023-24", "2024-25", "2025-26")

ARCHIVE_DIR = PROJECT_ROOT / "data" / "raw" / "archive"

# The archive writes goalkeepers as GK; everywhere else in this project they
# are GKP, matching the FPL API's own singular_name_short.
POSITION_ALIASES = {"GK": "GKP", "GKP": "GKP", "DEF": "DEF", "MID": "MID", "FWD": "FWD"}

REQUEST_TIMEOUT = 60


def season_url(season: str) -> str:
    """URL of the merged per-gameweek file for a season."""
    return f"{ARCHIVE_BASE}/{season}/gws/merged_gw.csv"


def player_key(season: str, element: int | pd.Series) -> int | pd.Series:
    """A player id that stays unique across seasons.

    FPL reuses element ids every season, so grouping history by `element`
    alone silently splices unrelated players' careers together — and a rolling
    "form" feature built over that join is nonsense the model will happily
    learn from.

    Args:
        season: Season label, e.g. "2024-25".
        element: FPL element id within that season.

    Returns:
        Start year * 100000 + element. Deterministic, so re-running the import
        produces identical ids.
    """
    start_year = int(season.split("-", maxsplit=1)[0])
    return start_year * 100_000 + element


def download_season(season: str, *, refresh: bool = False) -> Path:
    """Fetch one season's merged gameweek file, caching it on disk.

    Args:
        season: Season label, e.g. "2024-25".
        refresh: Re-download even if the cached file exists.

    Returns:
        Path to the cached CSV.

    Raises:
        requests.HTTPError: if the archive does not have that season.
    """
    return _cached(season_url(season), ARCHIVE_DIR / f"{season}.csv", refresh=refresh)


def download_table(season: str, name: str) -> Path:
    """Fetch one of a season's other files, e.g. "fixtures" or "players_raw"."""
    url = f"{ARCHIVE_BASE}/{season}/{name}.csv"
    return _cached(url, ARCHIVE_DIR / f"{season}-{name}.csv")


def _cached(url: str, path: Path, *, refresh: bool = False) -> Path:
    """Download a file unless it is already on disk. Raises on a bad status."""
    # Past seasons never change, so a cached file is as good as a fresh one and
    # saves the archive a few megabytes on every run.
    if path.exists() and not refresh:
        logger.info("using cached %s", path.name)
        return path

    logger.info("downloading %s", path.name)
    response = requests.get(url, timeout=REQUEST_TIMEOUT)
    response.raise_for_status()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(response.content)
    logger.info("saved %s, %.1f MB", path.name, len(response.content) / 1e6)

    return path


def normalise(frame: pd.DataFrame, season: str, columns: list[str]) -> pd.DataFrame:
    """Shape one season's archive file to the history table.

    Args:
        frame: Raw CSV contents.
        season: Season label, added as a column.
        columns: Column names the target table accepts.

    Returns:
        A frame containing only known columns, deduplicated on the primary key.
    """
    frame = frame.copy()
    frame["season"] = season

    if "position" in frame.columns:
        frame["position"] = frame["position"].map(POSITION_ALIASES).fillna(frame["position"])

    if "was_home" in frame.columns:
        frame["was_home"] = frame["was_home"].astype(bool).astype(int)

    # `round` is the gameweek a match was scored in. Some seasons carry only
    # the `GW` column, which is the same number.
    if "round" not in frame.columns and "GW" in frame.columns:
        frame["round"] = frame["GW"]

    keep = [column for column in columns if column in frame.columns]
    missing = sorted(set(columns) - set(keep))
    if missing:
        # Older seasons predate columns like defensive_contribution. Left as
        # NULL rather than zero: zero would assert the player made no tackles,
        # when the truth is that nobody was counting.
        logger.debug("%s: columns not in this season's file: %s", season, missing)

    result = frame[keep]

    before = len(result)
    result = result.drop_duplicates(subset=["season", "element", "fixture"])
    if len(result) < before:
        # The archive occasionally repeats a row verbatim. Dropping here rather
        # than letting INSERT OR REPLACE absorb it keeps the count visible.
        logger.info("%s: dropped %d duplicate rows", season, before - len(result))

    return result


def import_season(conn: sqlite3.Connection, season: str, *, refresh: bool = False) -> int:
    """Download, normalise and store one season.

    Args:
        conn: Open connection with the schema applied.
        season: Season label, e.g. "2024-25".
        refresh: Re-download even if cached.

    Returns:
        Number of rows written.
    """
    path = download_season(season, refresh=refresh)
    raw = pd.read_csv(path)
    columns = table_columns(conn, "player_gameweek_history")

    return upsert(conn, "player_gameweek_history", normalise(raw, season, columns))


def import_all(
    conn: sqlite3.Connection,
    seasons: tuple[str, ...] = SEASONS,
    *,
    refresh: bool = False,
) -> dict[str, int]:
    """Import every configured season.

    Args:
        conn: Open connection with the schema applied.
        seasons: Season labels to import.
        refresh: Re-download even if cached.

    Returns:
        Mapping of season to rows written.
    """
    return {season: import_season(conn, season, refresh=refresh) for season in seasons}
