"""Evaluate points baselines on the gameweek data available.

    python -m scripts.evaluate_model              # this season, from the API
    python -m scripts.evaluate_model --history    # past seasons, from the archive

Run as a module, not as a path: `src` is only importable from the project root,
and `python scripts/...` puts scripts/ on sys.path instead.

Prints a walk-forward comparison. These are the numbers a points model has to
beat before it is worth deploying — the minutes model is evaluated separately
by scripts.train_minutes.
"""

from __future__ import annotations

import argparse
import logging
import sqlite3
from pathlib import Path

import pandas as pd

from src.features.build import build_history_table, build_training_table, feature_columns
from src.models.evaluate import BY_GAMEWEEK, BY_PERIOD, Split, evaluate_baselines

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"


def load(conn: sqlite3.Connection, history: bool) -> tuple[pd.DataFrame, Split, str]:
    """Pick the table to evaluate on.

    Args:
        conn: Open connection to fpl.db.
        history: Use imported past seasons instead of the current one.

    Returns:
        The modelling table, the split that orders it, and a label.
    """
    if history:
        return build_history_table(conn), BY_PERIOD, "past seasons"
    return build_training_table(conn), BY_GAMEWEEK, "this season"


def main() -> int:
    """Run the evaluation. Returns a process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--history",
        action="store_true",
        help="Evaluate on imported past seasons rather than the season in progress.",
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        frame, split, source = load(conn, args.history)
        played = conn.execute("SELECT COUNT(*) FROM gameweeks WHERE finished = 1").fetchone()[0]

    print(f"\nSource:           {source}")
    print(f"Gameweeks played: {played}")
    print(f"Training rows:    {len(frame):,}")

    if frame.empty:
        print(
            "\nNothing to evaluate on this season yet — no gameweek has finished, so\n"
            "there is no target to learn from. Two ways forward:\n"
            "  python -m scripts.import_history       past seasons, available now\n"
            "  python -m src.ingestion.pull_data --full   after GW1 finishes"
        )
        return 0

    print(f"Features:         {len(feature_columns(frame))}")
    print(f"\n{'=' * 78}\nWalk-forward baselines — points\n{'=' * 78}")

    for result in evaluate_baselines(frame, split=split):
        print(result.summary())

    print(
        "\nMAE(starters) is the number that matters. Scored across every player, any\n"
        "model looks strong for a trivial reason: it predicts near-zero for the quarter\n"
        "of the league that never plays, and it is right."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
