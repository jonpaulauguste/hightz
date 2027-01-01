"""Real starting lineups from the Premier League's match feed.

    python -m src.ingestion.match_lineups                    # this season, what is missing
    python -m src.ingestion.match_lineups --season 2025-26   # a past one, for back-tests

FPL knows a player as a defender or a midfielder, never as a left-back or a
number ten. The match feed gives each side's real formation and who stood where
in it, so the lineups page can draw the shape a club plays instead of counting
position classes.

Ids line up without any matching by name: the feed's match id is FPL's
`fixtures.code`, its player id is `players.code`, its team id `teams.code`.

The feed is undocumented, so nothing it says is taken on trust: a match is
stored only if both sides are complete elevens that spell their formation.
Anything else is logged and asked for again on the next run. Results are kept
in git, one file per season, because the refresh runner starts with no state.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sqlite3
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

import pandas as pd
import requests

from src.ingestion import archive
from src.ingestion.database import DEFAULT_DB_PATH, PROJECT_ROOT
from src.ingestion.fpl_client import FPLClient
from src.ingestion.transform import POSITION_BY_ELEMENT_TYPE

logger = logging.getLogger(__name__)

FEED_URL = "https://sdp-prem-prod.premier-league-prod.pulselive.com/api/v3"
STORE_DIR = PROJECT_ROOT / "data" / "formations"

# Past seasons serve the back-test only, so they stay out of git.
PAST_DIR = PROJECT_ROOT / "data" / "raw" / "formations"

ELEVEN = 11
MIN_LINES = 4  # keeper, defence, midfield, attack

# The client has already retried each of these, so three in a row is an outage
# rather than bad luck. Waiting out hundreds of matches would take hours.
MAX_FAILURES_IN_A_ROW = 3

# Answers that arrive but cannot be used. A few late team sheets are normal; a
# whole gameweek of them means the feed has changed shape.
MAX_UNUSABLE_IN_A_ROW = 10

# New seasons start in the summer.
SEASON_START_MONTH = 7


def _parse_side(side: dict[str, Any]) -> tuple[int, dict]:
    """One side's team code, formation and lines. Raises ValueError if unsound."""
    formation = side["formation"]["formation"]
    lines = [[int(player) for player in line] for line in side["formation"]["lineup"]]
    players = [player for line in lines for player in line]
    if len(players) != ELEVEN or len(set(players)) != ELEVEN:
        raise ValueError(f"{len(set(players))} different players")
    if len(lines[0]) != 1:
        raise ValueError(f"{len(lines[0])} goalkeepers")
    if "-".join(str(len(line)) for line in lines[1:]) != formation:
        raise ValueError(f"lines do not spell {formation}")
    if len(lines) < MIN_LINES or not all(lines):
        raise ValueError(f"{formation} is not a formation")
    return int(side["teamId"]), {"formation": formation, "lines": lines}


def parse_lineups(payload: Any) -> dict[int, dict] | None:
    """Both elevens from one feed response, or None if either is unsound.

    Args:
        payload: Decoded JSON, of whatever shape the feed sent.

    Returns:
        Team code to `{"formation", "lines"}`. Lines hold player codes, the
        keeper's first, each ordered from the team's own right to its left.
    """
    try:
        sides = dict(_parse_side(payload[key]) for key in ("home_team", "away_team"))
    except (KeyError, IndexError, TypeError, ValueError) as error:
        logger.debug("unusable lineups: %r", error)
        return None
    players = {p for side in sides.values() for line in side["lines"] for p in line}
    return sides if len(players) == 2 * ELEVEN else None


def load_store(path: Path) -> list[dict]:
    """The stored matches, oldest first; an empty list if there are none yet."""
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))["matches"]


def _write_store(path: Path, matches: list[dict]) -> None:
    """Replace the store in one step, one match to a line so diffs stay small."""
    matches = sorted(matches, key=lambda m: (m["kickoff"], m["code"]))
    lines = ",\n".join(json.dumps(match, separators=(",", ":")) for match in matches)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    try:
        temporary.write_text(f'{{"matches":[\n{lines}\n]}}\n', encoding="utf-8")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def update_store(path: Path, finished: Iterable[dict], fetch: Callable[[int], Any]) -> int:
    """Add every finished match that is not stored yet.

    Args:
        path: The season's store.
        finished: Matches as `finished_fixtures` returns them.
        fetch: Gets one match's feed response by match code. Network errors
            are logged and skipped; anything else is a bug and propagates.

    Returns:
        How many matches were added. Whatever was fetched before a crash is
        still written.
    """
    matches = load_store(path)
    stored = {match["code"] for match in matches}
    missing = [match for match in finished if match["code"] not in stored]
    added = failures = unusable = 0

    try:
        for match in missing:
            code = match["code"]
            try:
                sides = parse_lineups(fetch(code))
            except requests.RequestException as error:
                logger.warning("match %d: fetch failed (%s), will retry next run", code, error)
                failures += 1
                if failures >= MAX_FAILURES_IN_A_ROW:
                    logger.warning("match feed looks down, giving up until next run")
                    break
                continue
            failures = 0

            if sides is None or set(sides) != set(match["teams"]):
                logger.warning("match %d: no usable lineups, will retry next run", code)
                unusable += 1
                if unusable >= MAX_UNUSABLE_IN_A_ROW:
                    logger.warning("match feed has nothing usable, giving up until next run")
                    break
                continue
            unusable = 0

            matches.append(
                {
                    "code": code,
                    "round": match["round"],
                    "kickoff": match["kickoff"],
                    "teams": {str(team): side for team, side in sides.items()},
                }
            )
            added += 1
    finally:
        if added:
            _write_store(path, matches)
    return added


def season_label(kickoff: str) -> str:
    """The season a kick-off time falls in, e.g. "2026-27"."""
    year, month = int(kickoff[:4]), int(kickoff[5:7])
    start = year if month >= SEASON_START_MONTH else year - 1
    return f"{start}-{(start + 1) % 100:02d}"


def finished_fixtures(conn: sqlite3.Connection) -> list[dict]:
    """Finished matches of the season in the database, oldest first."""
    rows = conn.execute(
        """
        SELECT f.code, f.event, f.kickoff_time, h.code, a.code
        FROM fixtures f
        JOIN teams h ON h.id = f.team_h
        JOIN teams a ON a.id = f.team_a
        WHERE f.finished = 1 AND f.event IS NOT NULL
        ORDER BY f.kickoff_time, f.code
        """
    )
    return [
        {"code": code, "round": round_, "kickoff": kickoff, "teams": (home, away)}
        for code, round_, kickoff, home, away in rows
    ]


def past_fixtures(season: str) -> list[dict]:
    """A completed season's matches from the archive, oldest first."""
    players = pd.read_csv(archive.download_table(season, "players_raw"))
    codes = players.drop_duplicates("team").set_index("team")["team_code"]
    fixtures = pd.read_csv(archive.download_table(season, "fixtures")).dropna(subset="event")
    return [
        {
            "code": int(f.code),
            "round": int(f.event),
            "kickoff": f.kickoff_time,
            "teams": (int(codes[f.team_h]), int(codes[f.team_a])),
        }
        for f in fixtures.sort_values(["kickoff_time", "code"]).itertuples()
    ]


def past_positions(season: str) -> pd.Series:
    """FPL position by player code in a completed season."""
    players = pd.read_csv(archive.download_table(season, "players_raw"))
    return players.set_index("code")["element_type"].map(POSITION_BY_ELEMENT_TYPE).dropna()


def main(argv: list[str] | None = None) -> int:
    """Fetch what is missing. A feed that is down is logged, not fatal."""
    parser = argparse.ArgumentParser(description="Store real lineups for finished matches.")
    parser.add_argument("--db", type=Path, default=DEFAULT_DB_PATH, help="the SQLite database")
    parser.add_argument("--store", type=Path, default=STORE_DIR, help="where season files live")
    parser.add_argument("--season", choices=archive.SEASONS, help="a past season instead")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if args.season:
        args.store, finished = PAST_DIR, past_fixtures(args.season)
    elif args.db.exists():
        with sqlite3.connect(args.db) as conn:
            finished = finished_fixtures(conn)
    else:
        raise SystemExit(f"No database at {args.db} — run the ingestion pipeline first.")
    if not finished:
        logger.info("no finished matches yet, nothing to fetch")
        return 0

    path = args.store / f"{season_label(finished[0]['kickoff'])}.json"
    with FPLClient(base_url=FEED_URL) as client:
        added = update_store(path, finished, lambda code: client.get(f"matches/{code}/lineups"))
    logger.info("%d matches added to %s, %d stored", added, path.name, len(load_store(path)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
