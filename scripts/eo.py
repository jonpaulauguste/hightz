"""Effective ownership by rank band, for the latest gameweek whose deadline has passed.

    python -m scripts.eo run            # sample every band, if there is a new gameweek
    python -m scripts.eo run --force    # sample even if this gameweek is done
    python -m scripts.eo run --scale 0.1   # a tenth of the sample, for testing

Run as a module, not as a path: `src` is only importable from the project root.

Picks are private until a deadline passes, so this always describes the
gameweek just locked, never the one being planned. It makes several thousand
requests at one a second — over an hour — so it runs on its own schedule and
skips straight out when the latest gameweek has already been sampled.
"""

from __future__ import annotations

import argparse
import json
import logging
import random
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd
import requests

from src.features.eo import (
    BANDS,
    OVERALL_LEAGUE,
    PER_PAGE,
    Band,
    chances_at,
    chips_played,
    managers_from_page,
    ownership,
    sample_pages,
    template,
)
from src.ingestion.fpl_client import FPLClient

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
EXPORT_PATH = PROJECT_ROOT / "data" / "exports" / "eo.json"
SNAPSHOT_DIR = PROJECT_ROOT / "data" / "snapshots"

# Players listed per band: anyone at least this owned or this effectively
# owned. Ownership matters on its own: a player most of the band owns but
# benched (or saw autosubbed off) can be 1% EO this week and 80% next.
MIN_SHARE = 1.0

# FPL's element_type codes. Anything else (the 2024/25 assistant managers) is
# not a footballer and is left out.
POSITION_BY_TYPE = {1: "GKP", 2: "DEF", 3: "MID", 4: "FWD"}


def latest_locked_gameweek(bootstrap: dict) -> dict | None:
    """The most recent gameweek whose deadline has passed."""
    now = datetime.now(UTC)
    locked = [
        event
        for event in bootstrap["events"]
        if datetime.fromisoformat(event["deadline_time"].replace("Z", "+00:00")) <= now
    ]
    return max(locked, key=lambda event: event["id"]) if locked else None


def load_snapshots() -> pd.DataFrame:
    """Every status snapshot on disk, for availability at the deadline."""
    files = sorted(SNAPSHOT_DIR.glob("*.csv"))
    if not files:
        return pd.DataFrame()
    return pd.concat(
        (
            pd.read_csv(f, usecols=["captured_at", "id", "status", "chance_of_playing_next_round"])
            for f in files
        ),
        ignore_index=True,
    )


def scaled(band: Band, scale: float) -> Band:
    """The same band with a smaller sample, for a quick test run."""
    return Band(band.key, band.label, band.first, band.last, max(PER_PAGE, int(band.size * scale)))


def sample_band(
    client: FPLClient, band: Band, gameweek: int, total: int, rng: random.Random
) -> list[dict]:
    """Picks for a random sample of managers ranked inside one band."""
    picks: list[dict] = []

    # Several thousand requests will meet the odd dropped connection. One
    # failure skips one page or one manager; it must never cost the hour of
    # sampling around it — the first full run died that way at ~90%.
    for page in sample_pages(band, total, rng):
        try:
            standings = client.get(
                f"leagues-classic/{OVERALL_LEAGUE}/standings/?page_standings={page}"
            )
        except requests.RequestException as error:
            logger.warning("skipping standings page %s: %s", page, error)
            continue
        rows = standings["standings"]["results"]
        for entry in managers_from_page(rows, band, total, rng):
            try:
                picks.append(client.get(f"entry/{entry}/event/{gameweek}/picks/"))
            except requests.RequestException as error:
                # A manager who joined after this deadline has no picks for it;
                # a timeout is just a timeout. Either way, one fewer in the sample.
                logger.info("skipping entry %s: %s", entry, error)

    logger.info("%s: %d managers sampled", band.label, len(picks))
    return picks


def run(force: bool, scale: float, seed: int) -> int:
    """Sample every band and write eo.json. Returns a process exit code."""
    client = FPLClient()
    bootstrap = client.get("bootstrap-static/")
    event = latest_locked_gameweek(bootstrap)
    if event is None:
        print("eo: no deadline has passed yet this season; nothing to sample.")
        return 0

    gameweek = event["id"]
    if EXPORT_PATH.exists() and not force:
        existing = json.loads(EXPORT_PATH.read_text(encoding="utf-8"))
        if existing.get("gameweek") == gameweek and existing.get("scale", 1.0) >= scale:
            print(f"eo: Gameweek {gameweek} is already sampled; nothing to do.")
            return 0

    total = int(bootstrap["total_players"])
    positions = {
        p["id"]: POSITION_BY_TYPE[p["element_type"]]
        for p in bootstrap["elements"]
        if p["element_type"] in POSITION_BY_TYPE
    }
    names = {p["id"]: p["web_name"] for p in bootstrap["elements"]}
    rng = random.Random(seed + gameweek)
    # How fit each player looked when managers were choosing, so the page can
    # tell a player benched for an injury from one benched for his form.
    at_deadline = chances_at(load_snapshots(), event["deadline_time"])

    bands = []
    for band in BANDS:
        picks = sample_band(client, scaled(band, scale), gameweek, total, rng)
        frame = ownership(picks)
        bands.append(
            {
                "key": band.key,
                "label": band.label,
                "first": band.first,
                "last": band.upper(total),
                "sampled": len(picks),
                "chips": chips_played(picks),
                "template": template(frame, positions),
                "players": [
                    {
                        "id": int(row.element),
                        "eo": float(row.eo),
                        "owned": float(row.owned),
                        "starting": float(row.starting),
                        "captain": float(row.captain),
                        "selected": float(row.selected),
                        "intended": float(row.intended),
                        **(
                            {"chanceAtDeadline": at_deadline[int(row.element)]}
                            if int(row.element) in at_deadline
                            else {}
                        ),
                    }
                    for row in frame[
                        (frame["eo"] >= MIN_SHARE) | (frame["owned"] >= MIN_SHARE)
                    ].itertuples()
                ],
            }
        )

    payload = {
        "generated_at": datetime.now(UTC).isoformat(),
        "gameweek": gameweek,
        "deadline": event["deadline_time"],
        "totalManagers": total,
        "scale": scale,
        "bands": bands,
    }
    EXPORT_PATH.write_text(json.dumps(payload, indent=1), encoding="utf-8")

    print(f"\neo: Gameweek {gameweek} -> {EXPORT_PATH.relative_to(PROJECT_ROOT)}")
    for band in bands:
        top = ", ".join(
            f"{names.get(p['id'], p['id'])} {p['eo']:.0f}%" for p in band["players"][:5]
        )
        print(f"  {band['label']:<12} n={band['sampled']:<5} top EO {top}")
    return 0


def main(argv: list[str] | None = None) -> int:
    """Parse arguments and run."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["run"])
    parser.add_argument("--force", action="store_true", help="Sample even if already done.")
    parser.add_argument("--scale", type=float, default=1.0, help="Fraction of the full sample.")
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")
    return run(args.force, args.scale, args.seed)


if __name__ == "__main__":
    raise SystemExit(main())
