"""Export data from SQLite into small, git-committable files.

Why this exists: GitHub Actions runners are ephemeral. The SQLite database does
not survive a run, and committing a binary .db to git would bloat history.

Two different problems, two different exports:

1. **Snapshots** (`data/snapshots/`) — a tiny CSV of price and transfer state,
   appended every few hours. The FPL API only ever shows the *current* value of
   `transfers_in_event`, so the only way to know the rate of change — which is
   what drives price rises and falls — is to sample it over time and diff.
   Nothing else can reconstruct this later, which makes it the one genuinely
   irreplaceable export.

2. **Exports** (`data/exports/`) — derived tables the frontend reads at build
   time. Written as JSON because that is what the frontend consumes directly;
   pandas reads it back with pd.read_json when needed. These are rebuildable
   from the API at any point, so they are a convenience rather than a record.

Run with:
    python scripts/export_data.py snapshot   # cheap, frequent
    python scripts/export_data.py full       # after a gameweek finishes
"""

from __future__ import annotations

import argparse
import json
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
SNAPSHOT_DIR = PROJECT_ROOT / "data" / "snapshots"

# How far back the price-watch window looks. FPL settles price changes once
# a day at roughly 01:30 UK, so a day of samples is the natural unit.
PRICE_WATCH_HOURS = 24

# Below this many samples the deltas are noise, not a trend.
MIN_SNAPSHOTS_FOR_TREND = 2
EXPORT_DIR = PROJECT_ROOT / "data" / "exports"

# Only the columns that change through the day. Keeping this narrow is what
# makes an every-few-hours commit cheap enough to run forever.
SNAPSHOT_COLUMNS = [
    "id",
    "now_cost",
    "transfers_in_event",
    "transfers_out_event",
    "selected_by_percent",
    "cost_change_event",
    "status",
    "chance_of_playing_next_round",
]


def write_snapshot(conn: sqlite3.Connection) -> Path:
    """Append one price/transfer snapshot, named by UTC hour.

    Args:
        conn: Open connection to fpl.db.

    Returns:
        Path written.
    """
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)

    df = pd.read_sql(f"SELECT {', '.join(SNAPSHOT_COLUMNS)} FROM players", conn)
    captured_at = datetime.now(UTC)
    df.insert(0, "captured_at", captured_at.isoformat(timespec="seconds"))

    # One file per month keeps the directory small while staying append-only.
    #
    # Dedup is on the EXACT captured_at value, not a rounded hour. An earlier
    # version stripped every row sharing the same hour, which silently deleted a
    # real sample when a manual run landed in the same hour as a scheduled one.
    # For an export whose whole purpose is measuring change over time, dropping
    # a sample is the one unacceptable failure — extra samples cost nothing.
    path = SNAPSHOT_DIR / f"{captured_at:%Y-%m}.csv"
    if path.exists():
        existing = pd.read_csv(path)
        stamp = df["captured_at"].iloc[0]
        existing = existing[existing["captured_at"] != stamp]
        df = pd.concat([existing, df], ignore_index=True)
        df = df.sort_values(["captured_at", "id"], ignore_index=True)

    df.to_csv(path, index=False)
    print(f"snapshot: {len(df):,} rows -> {path.relative_to(PROJECT_ROOT)}")
    return path


def write_exports(conn: sqlite3.Connection) -> list[Path]:
    """Write the derived tables the frontend consumes.

    Args:
        conn: Open connection to fpl.db.

    Returns:
        Paths written.
    """
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)

    queries = {
        "players": """
            SELECT p.id, p.web_name, p.full_name, p.position, t.short_name AS team,
                   p.price, p.total_points, p.minutes, p.starts, p.form,
                   p.points_per_game, p.selected_by_percent, p.status, p.news,
                   p.chance_of_playing_next_round,
                   p.expected_goals, p.expected_assists, p.expected_goal_involvements,
                   p.expected_goals_per_90, p.expected_assists_per_90,
                   p.defensive_contribution, p.ict_index
            FROM players p LEFT JOIN teams t ON t.id = p.team_id
            ORDER BY p.total_points DESC
        """,
        "teams": "SELECT * FROM teams ORDER BY id",
        "fixtures": """
            SELECT f.id, f.event, f.kickoff_time, f.finished,
                   h.short_name AS home, a.short_name AS away,
                   f.team_h_score, f.team_a_score,
                   f.team_h_difficulty, f.team_a_difficulty
            FROM fixtures f
            LEFT JOIN teams h ON h.id = f.team_h
            LEFT JOIN teams a ON a.id = f.team_a
            ORDER BY f.event, f.kickoff_time
        """,
        "gameweeks": "SELECT * FROM gameweeks ORDER BY id",
        "player_gameweeks": "SELECT * FROM player_gameweeks ORDER BY player_id, round",
    }

    written = []
    for name, sql in queries.items():
        df = pd.read_sql(sql, conn)
        path = EXPORT_DIR / f"{name}.json"
        # orient="records" gives a plain array of objects — the shape the
        # frontend expects, and readable back via pd.read_json.
        df.to_json(path, orient="records", indent=1)
        written.append(path)
        print(f"export: {len(df):>6,} rows -> {path.relative_to(PROJECT_ROOT)}")

    # A tiny manifest so the frontend can show data freshness honestly rather
    # than implying it is live.
    manifest = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "counts": {name: len(pd.read_sql(sql, conn)) for name, sql in queries.items()},
    }
    manifest_path = EXPORT_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    written.append(manifest_path)
    print(f"export: manifest -> {manifest_path.relative_to(PROJECT_ROOT)}")
    return written


def load_snapshots() -> pd.DataFrame:
    """Read every snapshot CSV into one frame, oldest first.

    Returns:
        All samples ever taken, or an empty frame if none exist yet.
    """
    files = sorted(SNAPSHOT_DIR.glob("*.csv"))
    if not files:
        return pd.DataFrame()

    frames = [pd.read_csv(path) for path in files]
    combined = pd.concat(frames, ignore_index=True)
    combined["captured_at"] = pd.to_datetime(combined["captured_at"], utc=True)
    return combined.sort_values("captured_at")


def write_price_watch(conn: sqlite3.Connection) -> Path:
    """Derive who is gaining and losing owners, and write it for the frontend.

    Two signals, because they become available at different times:

    * **Ownership drift** — the change in `selected_by_percent`. Works all year
      round, including pre-season, and is the only signal available before a
      gameweek opens.
    * **Net transfers** — `transfers_in_event` minus `transfers_out_event`.
      These count transfers *within the current gameweek*, so they sit at zero
      until Gameweek 1 opens and are the sharper signal once they move.

    Neither is a price prediction. FPL's own change thresholds are unpublished
    and depend on ownership, so this is deliberately reported as pressure, not
    as a forecast.

    Args:
        conn: Open connection to fpl.db, for current player metadata.

    Returns:
        Path written.
    """
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    path = EXPORT_DIR / "price_watch.json"

    snapshots = load_snapshots()
    players = pd.read_sql(
        """
        SELECT p.id, p.web_name, p.position, p.price, t.short_name AS team
        FROM players p LEFT JOIN teams t ON t.id = p.team_id
        """,
        conn,
    )

    payload: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "window_hours": PRICE_WATCH_HOURS,
        "snapshots": 0,
        "has_transfer_data": False,
        "movers": [],
    }

    if snapshots.empty:
        path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(f"price watch: no snapshots yet -> {path.relative_to(PROJECT_ROOT)}")
        return path

    latest_time = snapshots["captured_at"].max()
    window = snapshots[
        snapshots["captured_at"] >= latest_time - pd.Timedelta(hours=PRICE_WATCH_HOURS)
    ]
    capture_times = sorted(window["captured_at"].unique())
    payload["snapshots"] = len(capture_times)
    payload["window_from"] = pd.Timestamp(capture_times[0]).isoformat()
    payload["window_to"] = pd.Timestamp(latest_time).isoformat()

    if len(capture_times) < MIN_SNAPSHOTS_FOR_TREND:
        path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(
            f"price watch: only {len(capture_times)} sample(s) -> {path.relative_to(PROJECT_ROOT)}"
        )
        return path

    first = window[window["captured_at"] == capture_times[0]].set_index("id")
    last = window[window["captured_at"] == latest_time].set_index("id")
    hours = max((latest_time - capture_times[0]) / pd.Timedelta(hours=1), 1e-6)

    joined = last.join(first, rsuffix="_first", how="inner")

    # A NULL anywhere in these columns propagates to NaN and then blows up the
    # int() casts below. The schema permits NULL and the API has changed shape
    # between seasons, so treat a missing count as zero movement rather than
    # letting one bad field take down the whole export.
    numeric = [
        "selected_by_percent",
        "selected_by_percent_first",
        "transfers_in_event",
        "transfers_out_event",
        "transfers_in_event_first",
        "transfers_out_event_first",
        "cost_change_event",
    ]
    for column in numeric:
        if column in joined.columns:
            joined[column] = pd.to_numeric(joined[column], errors="coerce").fillna(0)
    joined["ownership_delta"] = joined["selected_by_percent"] - joined["selected_by_percent_first"]
    joined["net_transfers"] = joined["transfers_in_event"] - joined["transfers_out_event"]
    joined["net_transfers_first"] = (
        joined["transfers_in_event_first"] - joined["transfers_out_event_first"]
    )
    joined["net_transfer_delta"] = joined["net_transfers"] - joined["net_transfers_first"]
    joined["transfers_per_hour"] = joined["net_transfer_delta"] / hours

    payload["has_transfer_data"] = bool((joined["net_transfers"].abs() > 0).any())

    movers = joined.join(players.set_index("id"), how="inner", rsuffix="_now")
    # Keep only players actually moving, so the frontend never has to filter
    # a 592-row payload down to the handful that matter.
    moving = (movers["ownership_delta"].abs() > 0) | (movers["net_transfer_delta"].abs() > 0)
    movers = movers[moving]
    movers = movers.reindex(movers["ownership_delta"].abs().sort_values(ascending=False).index)

    payload["movers"] = [
        {
            "id": int(idx),
            "web_name": row["web_name"],
            "team": row["team"],
            "position": row["position"],
            "price": float(row["price"]),
            "ownership": round(float(row["selected_by_percent"]), 1),
            "ownership_delta": round(float(row["ownership_delta"]), 2),
            "net_transfer_delta": int(row["net_transfer_delta"]),
            "transfers_per_hour": round(float(row["transfers_per_hour"]), 1),
            "cost_change_event": int(row["cost_change_event"]),
        }
        for idx, row in movers.head(60).iterrows()
    ]

    path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    print(
        f"price watch: {len(payload['movers'])} mover(s) from {len(capture_times)} samples "
        f"-> {path.relative_to(PROJECT_ROOT)}"
    )
    return path


def main(argv: list[str] | None = None) -> int:
    """Run an export. Returns a process exit code."""
    parser = argparse.ArgumentParser(description="Export FPL data to git-committable files.")
    parser.add_argument(
        "mode",
        choices=["snapshot", "full"],
        help="snapshot = price/transfer state only; full = snapshot plus frontend exports",
    )
    args = parser.parse_args(argv)

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        write_snapshot(conn)
        # Price watch is recomputed on every run, including the cheap 3-hourly
        # one — that frequency is the entire point of the feature.
        write_price_watch(conn)
        if args.mode == "full":
            write_exports(conn)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
