"""Walk-forward evaluation of the minutes model against its baselines.

    python -m scripts.train_minutes                  # last 10 gameweeks
    python -m scripts.train_minutes --gameweeks 38   # a full season of folds

Run as a module, not as a path: `src` is only importable from the project root.

Trains on past-season history imported by scripts.import_history. Each fold
refits from scratch on everything before the gameweek being scored, so a run
over 38 folds trains 38 models and takes a few minutes — that cost is the
price of a number that means something.
"""

from __future__ import annotations

import argparse
import logging
import sqlite3
from pathlib import Path

from src.features.build import build_history_table, feature_columns
from src.models.evaluate import Split, evaluate_baselines
from src.models.minutes import MINUTES_BASELINES, TARGET, evaluate_model

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"

DEFAULT_GAMEWEEKS = 10


def trailing_split(periods: list[int], gameweeks: int) -> Split:
    """A split that scores only the most recent `gameweeks` folds.

    Every earlier gameweek still gets used — as training data. Restricting
    which folds are *scored* keeps a full-history run affordable without
    weakening the walk-forward guarantee.

    Args:
        periods: Sorted distinct time values in the table.
        gameweeks: How many of the most recent to score.

    Returns:
        A Split over the `period` column.
    """
    scored = max(1, min(gameweeks, len(periods) - 1))
    return Split(min_train_gameweeks=len(periods) - scored, time_column="period")


def main() -> int:
    """Run the evaluation. Returns a process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--gameweeks",
        type=int,
        default=DEFAULT_GAMEWEEKS,
        help=f"How many recent gameweeks to score (default {DEFAULT_GAMEWEEKS}).",
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        frame = build_history_table(conn)

    if frame.empty:
        raise SystemExit(
            "No history to train on. Import past seasons first:\n  python -m scripts.import_history"
        )

    features = feature_columns(frame)
    periods = sorted(frame["period"].unique())
    split = trailing_split(periods, args.gameweeks)
    seasons = ", ".join(sorted(frame["season"].unique()))

    print(f"\nSeasons:   {seasons}")
    print(f"Rows:      {len(frame):,}")
    print(f"Features:  {len(features)}")
    print(f"Scoring:   last {len(periods) - split.min_train_gameweeks} gameweeks, walk-forward")

    print(f"\n{'=' * 82}\nExpected minutes — model against baselines\n{'=' * 82}")

    errors, probabilities = evaluate_model(frame, features, split=split)
    results = evaluate_baselines(frame, baselines=MINUTES_BASELINES, target=TARGET, split=split)
    results.append(errors)

    for result in sorted(results, key=lambda r: r.rmse):
        print(result.summary())

    print(
        "\nRead RMSE, not MAE. MAE is minimised by committing to the most likely\n"
        "outcome, so 'he played 90 last week, he'll play 90' wins it by refusing to\n"
        "hedge — and is badly wrong the week a starter is rested. RMSE punishes those\n"
        "misses, which is what a squad-planning decision actually feels."
    )

    heading = "Probability quality — the numbers expected points will be built on"
    print(f"\n{'=' * 82}\n{heading}\n{'=' * 82}")

    print(probabilities.summary())

    if probabilities.calibration:
        print("\n  Calibration of P(60+ minutes)")
        print(f"  {'predicted':>10}  {'observed':>10}  {'rows':>7}")
        for predicted, observed, count in probabilities.calibration:
            print(f"  {predicted:>10.2f}  {observed:>10.2f}  {count:>7,}")
        print(
            "\n  A well-calibrated model has those two columns matching. It matters more\n"
            "  than accuracy here: 60% means 60% is what makes an expected-points sum\n"
            "  worth adding up."
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
