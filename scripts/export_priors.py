"""Freeze last season into a small file the pipeline can carry.

    python -m scripts.export_priors

**The problem this solves.** Everything the scout knows before a season has
been played comes from two tables built by one-off commands: the imported
archive (110,000 rows) and per-player season history. Neither survives a
scheduled run, because `data/fpl.db` is gitignored and every CI job starts from
an empty database. So the scheduled export produced a scout with no priors at
all — team quality read from a single match, and a start probability for a
nailed-on defender of 41%, because with nothing to fall back on it landed on
the average for his position.

The fix is to precompute the only part of the archive that is actually needed
and commit it. What comes out is about a tenth of a megabyte: one row per team
and one per player, holding last season's rates. It changes once a season, so
it belongs in git next to the other exports rather than being rebuilt nightly
from twenty megabytes of CSV.
"""

from __future__ import annotations

import json
import logging
import sqlite3
from pathlib import Path

import pandas as pd

from src.features.teams import match_totals, team_strength

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
EXPORT_PATH = PROJECT_ROOT / "data" / "exports" / "priors.json"

# The season these priors describe. Both spellings exist because the archive
# and the FPL API disagree about the separator.
PRIOR_SEASON = "2025-26"
PRIOR_SEASON_FPL = "2025/26"

# Player stats worth carrying forward. Totals rather than rates, so the
# consumer can shrink them however it likes.
PLAYER_STATS = [
    "minutes",
    "starts",
    "total_points",
    "goals_scored",
    "assists",
    "expected_goals",
    "expected_assists",
    "defensive_contribution",
    "saves",
    "bonus",
    "clean_sheets",
    "influence",
    "creativity",
    "threat",
]


def team_priors(conn: sqlite3.Connection) -> list[dict]:
    """Last season's attack and defence quality, by club name."""
    rows = pd.read_sql(
        "SELECT season, fixture, team, round, expected_goals, goals_scored "
        "FROM player_gameweek_history WHERE season = ?",
        conn,
        params=(PRIOR_SEASON,),
    )

    if rows.empty:
        logger.warning("no archive rows for %s — run scripts.import_history", PRIOR_SEASON)
        return []

    strength = team_strength(match_totals(rows))

    return [
        {
            "team": row["team"],
            "xg": round(float(row["xg"]), 3),
            "xgc": round(float(row["xgc"]), 3),
            "points": round(float(row["points"]), 2),
            "played": int(row["played"]),
        }
        for _, row in strength.iterrows()
    ]


def player_priors(conn: sqlite3.Connection) -> list[dict]:
    """Last season's totals per player, keyed by their current FPL id.

    Sourced from `player_seasons`, which comes from each player's own history
    endpoint — so it is already joined to the id the rest of the pipeline uses.
    No name matching, and none of the id reuse that makes the archive's
    `element` unusable across seasons.
    """
    available = pd.read_sql(
        "SELECT * FROM player_seasons WHERE season_name = ? LIMIT 1",
        conn,
        params=(PRIOR_SEASON_FPL,),
    )
    if available.empty:
        logger.warning("no player_seasons rows for %s — run pull_data --full", PRIOR_SEASON_FPL)
        return []

    columns = [stat for stat in PLAYER_STATS if stat in available.columns]
    frame = pd.read_sql(
        f"SELECT player_id, {', '.join(columns)} FROM player_seasons WHERE season_name = ?",
        conn,
        params=(PRIOR_SEASON_FPL,),
    )

    return [
        {"id": int(row["player_id"]), **{stat: _number(row[stat]) for stat in columns}}
        for _, row in frame.iterrows()
    ]


def _number(value: object) -> float | int:
    """Keep counts whole and rates to two places, and never emit NaN."""
    if value is None or pd.isna(value):
        return 0
    number = float(value)
    return int(number) if number.is_integer() else round(number, 2)


def main() -> int:
    """Write priors.json. Returns a process exit code."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        teams = team_priors(conn)
        players = player_priors(conn)

    if not teams or not players:
        raise SystemExit(
            "Refusing to write an empty priors file — it would silently strip the\n"
            "scout of everything it knows before a season starts. Run:\n"
            "  python -m scripts.import_history\n"
            "  python -m src.ingestion.pull_data --full"
        )

    payload = {"season": PRIOR_SEASON, "teams": teams, "players": players}
    EXPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    EXPORT_PATH.write_text(json.dumps(payload, indent=1), encoding="utf-8")

    size = EXPORT_PATH.stat().st_size / 1024
    print(f"\npriors: {len(teams)} teams, {len(players):,} players ({size:.0f} KB)")
    print(f"  -> {EXPORT_PATH.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
