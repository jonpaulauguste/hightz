"""Evaluate baselines (and later, models) on the gameweek data available.

    python -m scripts.evaluate_model

Run as a module, not as a path: `src` is only importable from the project root,
and `python scripts/...` puts scripts/ on sys.path instead.

Prints a walk-forward comparison. Until gameweeks have been played there is
nothing to evaluate, and it says so rather than inventing a number.
"""

from __future__ import annotations

import logging
import sqlite3
from pathlib import Path

from src.features.build import build_training_table, feature_columns
from src.models.evaluate import evaluate_baselines

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"


def main() -> int:
    """Run the evaluation. Returns a process exit code."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        frame = build_training_table(conn)
        played = conn.execute("SELECT COUNT(*) FROM gameweeks WHERE finished = 1").fetchone()[0]

    print(f"\nGameweeks played: {played}")
    print(f"Training rows:    {len(frame):,}")

    if frame.empty:
        print(
            "\nNothing to evaluate yet. The FPL API publishes no per-gameweek history\n"
            "until the first gameweek finishes, so there is no target to learn from.\n"
            "Re-run after GW1 with: python -m src.ingestion.pull_data --full"
        )
        return 0

    print(f"Features:         {len(feature_columns(frame))}")
    print(f"\n{'=' * 78}\nWalk-forward baselines\n{'=' * 78}")

    for result in evaluate_baselines(frame):
        print(result.summary())

    print(
        "\nMAE(starters) is the number that matters. Scored across every player, any\n"
        "model looks strong for a trivial reason: it predicts near-zero for the quarter\n"
        "of the league that never plays, and it is right."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
