"""Pull FPL API data into SQLite. This is the pipeline's entry point.

    python -m src.ingestion.pull_data                    # snapshot only (~2 requests)
    python -m src.ingestion.pull_data --full             # + per-player history (~600 reqs, ~10 min)
    python -m src.ingestion.pull_data --full --limit 20  # quick test of the full path

Layering — each module has one job and only depends downward:
    fpl_client.py  network        → returns JSON
    transform.py   pandas         → JSON to typed DataFrames
    database.py    SQLite         → DataFrames to tables
    pull_data.py   orchestration  → wires them together, handles the CLI

That is why this file has almost no logic in it. Orchestration code that also
parses, transforms and writes is the code that becomes untestable.
"""

from __future__ import annotations

import argparse
import json
import logging
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import requests

from src.ingestion import database, transform
from src.ingestion.fpl_client import FPLClient

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
RAW_DATA_DIR = PROJECT_ROOT / "data" / "raw"


def save_raw_json(payload: Any, name: str) -> Path:
    """Archive an API response to data/raw/ with a UTC timestamp.

    The FPL API only ever serves *today's* data — once a gameweek passes, that
    snapshot is gone for good. Archiving every pull gives a reproducible history
    and lets you re-run analysis offline without hitting the API again.

    Args:
        payload: Decoded JSON to write.
        name: Short label for the filename, e.g. "bootstrap-static".

    Returns:
        The path written to.
    """
    RAW_DATA_DIR.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(UTC).strftime("%Y-%m-%dT%H-%M-%SZ")
    path = RAW_DATA_DIR / f"{name}-{timestamp}.json"
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path


def load_snapshot(
    conn: sqlite3.Connection, client: FPLClient, archive: bool = True
) -> dict[str, int]:
    """Pull and store teams, gameweeks, players and fixtures.

    This is the cheap pull: two API requests total. Run it as often as you like
    — before every deadline, for instance, to catch price and injury changes.

    Args:
        conn: Open database connection with the schema already created.
        client: API client.
        archive: Whether to save raw responses to data/raw/.

    Returns:
        Rows written per table.
    """
    logger.info("Fetching bootstrap-static ...")
    bootstrap = client.bootstrap_static()
    if archive:
        save_raw_json(bootstrap, "bootstrap-static")

    logger.info("Fetching fixtures ...")
    fixtures = client.fixtures()
    if archive:
        save_raw_json(fixtures, "fixtures")

    written = {}
    # Order matters: players and fixtures reference teams and gameweeks, and
    # foreign keys are enforced, so parents must be inserted first.
    written["teams"] = database.upsert(
        conn,
        "teams",
        transform.teams_frame(bootstrap, database.table_columns(conn, "teams")),
    )
    written["gameweeks"] = database.upsert(
        conn,
        "gameweeks",
        transform.gameweeks_frame(bootstrap, database.table_columns(conn, "gameweeks")),
    )
    written["players"] = database.upsert(
        conn,
        "players",
        transform.players_frame(bootstrap, database.table_columns(conn, "players")),
    )
    written["fixtures"] = database.upsert(
        conn,
        "fixtures",
        transform.fixtures_frame(fixtures, database.table_columns(conn, "fixtures")),
    )
    return written


def load_player_histories(
    conn: sqlite3.Connection, client: FPLClient, limit: int | None = None
) -> dict[str, int]:
    """Pull per-gameweek and past-season history for every player.

    This is the expensive pull: one request per player, rate limited to 1/sec,
    so roughly 10 minutes for a full squad list. Each player is committed as it
    completes, so an interrupted run keeps everything fetched so far.

    Args:
        conn: Open database connection.
        client: API client.
        limit: Stop after this many players. Useful for testing the path
            without waiting 10 minutes.

    Returns:
        Rows written per table.
    """
    player_ids = [row[0] for row in conn.execute("SELECT id FROM players ORDER BY id")]
    if limit is not None:
        player_ids = player_ids[:limit]

    pgw_columns = database.table_columns(conn, "player_gameweeks")
    season_columns = database.table_columns(conn, "player_seasons")

    written = {"player_gameweeks": 0, "player_seasons": 0}
    failures = 0

    for index, player_id in enumerate(player_ids, start=1):
        try:
            summary = client.element_summary(player_id)
        except requests.RequestException as error:
            # One bad player should not abandon a 10-minute run. Log it, keep going,
            # and report the total at the end so failures are never silent.
            # Deliberately narrow: a network error is recoverable, but a bug in
            # our own transform code should still crash loudly.
            failures += 1
            logger.warning("player %d: fetch failed (%s) — skipping", player_id, error)
            continue

        written["player_gameweeks"] += database.upsert(
            conn,
            "player_gameweeks",
            transform.player_gameweeks_frame(player_id, summary, pgw_columns),
        )
        written["player_seasons"] += database.upsert(
            conn,
            "player_seasons",
            transform.player_seasons_frame(player_id, summary, season_columns),
        )

        # Commit incrementally so a crash at player 500 does not lose players 1-499.
        conn.commit()

        if index % 50 == 0 or index == len(player_ids):
            logger.info("  %d/%d players", index, len(player_ids))

    if failures:
        logger.warning("%d player(s) failed to fetch", failures)
    return written


def load_gameweeks_live(
    conn: sqlite3.Connection, client: FPLClient, gameweeks: list[int] | None = None
) -> int:
    """Pull per-gameweek history for every player, one request per gameweek.

    The cheap route to the same table `load_player_histories` fills. That one
    asks each player in turn — 592 requests, ten minutes, and it has to be
    repeated in full every week. This asks each *gameweek* instead, so keeping
    up costs one request a week.

    Args:
        conn: Open database connection.
        client: API client.
        gameweeks: Gameweeks to pull. Defaults to every one that has started.

    Returns:
        Rows written.
    """
    if gameweeks is None:
        gameweeks = [
            row[0]
            for row in conn.execute(
                "SELECT DISTINCT event FROM fixtures WHERE started = 1 AND event IS NOT NULL"
                " ORDER BY event"
            )
        ]

    if not gameweeks:
        logger.info("no gameweek has started yet — nothing to pull")
        return 0

    cursor = conn.execute("SELECT * FROM fixtures")
    names = [column[0] for column in cursor.description]
    fixtures = {row[names.index("id")]: dict(zip(names, row, strict=True)) for row in cursor}
    teams = dict(conn.execute("SELECT id, team_id FROM players").fetchall())
    columns = database.table_columns(conn, "player_gameweeks")

    written = 0
    for gameweek in gameweeks:
        live = client.event_live(gameweek)

        # The live payload does not name a player's club, and the transform
        # needs it to work out who was at home.
        for element in live.get("elements") or []:
            element["team_id"] = teams.get(element.get("id"))

        frame = transform.event_live_frame(gameweek, live, fixtures, columns)
        written += database.upsert(conn, "player_gameweeks", frame)
        conn.commit()
        logger.info("  GW%d: %d rows", gameweek, len(frame))

    return written


def main(argv: list[str] | None = None) -> int:
    """Run the pipeline. Returns a process exit code."""
    parser = argparse.ArgumentParser(description="Pull FPL API data into SQLite.")
    parser.add_argument(
        "--full",
        action="store_true",
        help="also pull per-player history (one request per player, ~10 minutes)",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="with --full, only process this many players",
    )
    parser.add_argument(
        "--db",
        type=Path,
        default=database.DEFAULT_DB_PATH,
        help="path to the SQLite database",
    )
    parser.add_argument(
        "--gameweeks",
        action="store_true",
        help="pull per-gameweek history via /event/{gw}/live/ — one request per "
        "gameweek rather than one per player",
    )
    parser.add_argument(
        "--no-archive", action="store_true", help="skip writing raw JSON to data/raw/"
    )
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    with database.connect(args.db) as conn, FPLClient() as client:
        database.create_schema(conn)

        load_snapshot(conn, client, archive=not args.no_archive)
        if args.gameweeks:
            load_gameweeks_live(conn, client)
        if args.full:
            load_player_histories(conn, client, limit=args.limit)

        counts = database.row_counts(conn)

    print(f"\nDatabase: {args.db}")
    for table, count in counts.items():
        print(f"  {table:<20} {count:>7,} rows")

    if counts.get("player_gameweeks", 0) == 0:
        print(
            "\nNote: player_gameweeks is empty — no gameweek has kicked off yet.\n"
            "Once one has, --gameweeks fills it in a single request per gameweek."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
