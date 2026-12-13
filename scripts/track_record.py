"""The track record page: freeze each gameweek's predictions, then score them.

    python -m scripts.track_record freeze   # copy this week's picks, until the deadline
    python -m scripts.track_record export   # write track_record.json for the frontend

`freeze` reads the exports, not the database, so it records exactly what the
site was showing. Run it after scripts.scout and scripts.captain export.
"""

from __future__ import annotations

import argparse
import json
import logging
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from scripts.captain import live_record
from scripts.scout import replay
from src.features.track_record import (
    captain_rows,
    deadline_of,
    freeze_entry,
    gameweek_to_freeze,
    price_summary,
    scout_rows,
    summarise,
)
from src.models.minutes_live import season_check
from src.models.scout_eval import SHORTLIST

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
EXPORTS = PROJECT_ROOT / "data" / "exports"
PREDICTIONS = PROJECT_ROOT / "data" / "predictions"
EXPORT_PATH = EXPORTS / "track_record.json"


def _read(path: Path) -> dict | list:
    return json.loads(path.read_text(encoding="utf-8"))


def frozen_path(gameweek: int) -> Path:
    """Where a gameweek's frozen predictions live."""
    return PREDICTIONS / f"gw{gameweek:02d}.json"


def run_freeze(now: datetime | None = None) -> int:
    """Copy this week's shortlist and captain into data/predictions/, if before the deadline."""
    now = now or datetime.now(UTC)
    scout = _read(EXPORTS / "scout.json")
    gameweeks = _read(EXPORTS / "gameweeks.json")
    gameweek = gameweek_to_freeze(scout, gameweeks, now)
    if gameweek is None:
        print("Nothing to freeze: the projected gameweek's deadline has passed.")
        return 0

    deadline = deadline_of(gameweeks, gameweek)
    path = frozen_path(gameweek)
    entry = freeze_entry(scout, _read(EXPORTS / "captain.json"), gameweek, deadline, now)
    PREDICTIONS.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(entry, indent=1) + "\n", encoding="utf-8")
    print(f"Froze gameweek {gameweek} ({len(entry['shortlist'])} players) -> {path.name}")
    return 0


def load_frozen() -> dict[int, dict]:
    """Every frozen gameweek on disk."""
    if not PREDICTIONS.exists():
        return {}
    entries = (_read(path) for path in sorted(PREDICTIONS.glob("gw*.json")))
    return {int(entry["gameweek"]): entry for entry in entries}


def actual_points(conn: sqlite3.Connection) -> dict[int, pd.Series]:
    """Points per player, per finished gameweek, double gameweeks summed."""
    frame = pd.read_sql(
        """
        SELECT pg.round, pg.player_id AS player_key, pg.total_points
        FROM player_gameweeks pg JOIN gameweeks g ON g.id = pg.round
        WHERE g.finished = 1
        """,
        conn,
    )
    return {
        int(gameweek): rows.groupby("player_key")["total_points"].sum()
        for gameweek, rows in frame.groupby("round")
    }


def build_export(conn: sqlite3.Connection) -> dict:
    """Assemble track_record.json: the scout, captaincy, minutes and price records."""
    frozen = load_frozen()
    actual = actual_points(conn)
    scout = scout_rows(replay(conn), frozen, actual)
    captain = captain_rows(live_record(conn), frozen, actual)
    price_path = EXPORTS / "price_watch.json"

    return {
        "generated_at": pd.Timestamp.now("UTC").isoformat(),
        "shortlist": SHORTLIST,
        "summary": summarise(scout, captain),
        "scout": scout,
        "captain": captain,
        "minutes": season_check(conn),
        "price": price_summary(_read(price_path)) if price_path.exists() else None,
    }


def run_export() -> int:
    """Write track_record.json."""
    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH}. Run python -m src.ingestion.pull_data first.")
    with sqlite3.connect(DB_PATH) as conn:
        payload = build_export(conn)
    EXPORT_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    summary = payload["summary"]
    print(
        f"Track record: {summary['weeks']} gameweeks ({summary['frozenWeeks']} frozen) "
        f"-> {EXPORT_PATH.relative_to(PROJECT_ROOT)}"
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    """Command-line entry point."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("mode", choices=["freeze", "export"])
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.WARNING)
    return run_freeze() if args.mode == "freeze" else run_export()


if __name__ == "__main__":
    raise SystemExit(main())
