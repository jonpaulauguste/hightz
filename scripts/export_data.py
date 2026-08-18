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
   time. These are rebuildable from the API at any point, so they are a
   convenience rather than a record.

Run with:
    python scripts/export_data.py snapshot   # cheap, frequent
    python scripts/export_data.py full       # after a gameweek finishes
"""

from __future__ import annotations

import argparse
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
SNAPSHOT_DIR = PROJECT_ROOT / "data" / "snapshots"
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
        path = EXPORT_DIR / f"{name}.csv"
        df.to_csv(path, index=False)
        written.append(path)
        print(f"export: {len(df):>6,} rows -> {path.relative_to(PROJECT_ROOT)}")
    return written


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
        if args.mode == "full":
            write_exports(conn)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
