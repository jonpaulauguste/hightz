"""Print whether the exports need rebuilding because a deadline has passed.

    python -m scripts.deadline_due    # prints true or false

Used by refresh-exports.yml. The site names the next gameweek from the last
export, so once that deadline passes every page is one gameweek behind. FPL
takes up to an hour to move on itself, and a rebuild before it has would only
publish the old gameweek again, so both have to be true.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import requests

from src.ingestion.fpl_client import FPLClient

GAMEWEEKS_PATH = Path(__file__).resolve().parents[1] / "data" / "exports" / "gameweeks.json"


def next_gameweek(gameweeks: list[dict]) -> dict | None:
    """The gameweek flagged as next, or None once the season's last has gone."""
    return next((gw for gw in gameweeks if gw["is_next"]), None)


def is_due(exported: list[dict], ask_fpl: Callable[[], list[dict]], now: datetime) -> bool:
    """Whether the exported next gameweek has closed and FPL has moved past it.

    Args:
        exported: Gameweeks as last exported.
        ask_fpl: Fetches FPL's gameweeks. Called only after a deadline.
        now: The current time, with a time zone.
    """
    upcoming = next_gameweek(exported)
    if upcoming is None or datetime.fromisoformat(upcoming["deadline_time"]) > now:
        return False

    try:
        current = ask_fpl()
    except requests.RequestException as error:
        # Normal for a while after a deadline. The next check tries again.
        print(f"FPL is not answering yet: {error}", file=sys.stderr)
        return False
    if not current:
        return False

    moved_to = next_gameweek(current)
    return moved_to is None or moved_to["id"] != upcoming["id"]


def fpl_gameweeks() -> list[dict]:
    """The gameweeks FPL is publishing now."""
    with FPLClient() as client:
        return client.bootstrap_static().get("events") or []


def main() -> int:
    """Print true or false for the workflow to read."""
    exported = json.loads(GAMEWEEKS_PATH.read_text(encoding="utf-8"))
    print(str(is_due(exported, fpl_gameweeks, datetime.now(UTC))).lower())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
