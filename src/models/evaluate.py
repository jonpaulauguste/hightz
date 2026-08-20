"""Walk-forward evaluation for gameweek points models.

Two ideas carry this module.

**Walk-forward, never random.** FPL data is a time series. A random train/test
split lets the model learn from gameweek 20 to predict gameweek 5, which is not
a thing it can ever do in use, and inflates every metric. Instead the model is
trained on gameweeks 1..N and scored on N+1, then the window slides forward.
That is exactly how the model gets used, so the score means something.

**Baselines first.** A model is only worth deploying if it beats the obvious
alternatives, and in FPL the obvious alternatives are strong: predicting a
player's recent average is genuinely hard to beat. Every model here is reported
against them rather than in isolation, because an MAE of 2.1 sounds good until
you learn that "predict their last three games" scores 2.0.

The headline metric is MAE in points. RMSE is reported alongside because it
punishes the large misses — hauls — that MAE forgives, and hauls are what win
gameweeks.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

# The model has to see at least this many gameweeks before its first prediction
# is worth scoring. Below it the rolling features are mostly null.
MIN_TRAIN_GAMEWEEKS = 3

# Minutes threshold for the "starters only" view of the metrics.
STARTER_MINUTES = 60


@dataclass
class FoldResult:
    """One step of the walk-forward: train on everything before, score on this."""

    gameweek: int
    n_train: int
    n_test: int
    mae: float
    rmse: float
    mae_starters: float
    n_starters: int


@dataclass
class EvaluationResult:
    """Everything a walk-forward run produced."""

    name: str
    folds: list[FoldResult] = field(default_factory=list)

    @property
    def mae(self) -> float:
        """Mean absolute error across every scored row, weighted by fold size."""
        total = sum(f.n_test for f in self.folds)
        if total == 0:
            return float("nan")
        return sum(f.mae * f.n_test for f in self.folds) / total

    @property
    def rmse(self) -> float:
        """Root mean squared error, pooled across folds."""
        total = sum(f.n_test for f in self.folds)
        if total == 0:
            return float("nan")
        squared = sum((f.rmse**2) * f.n_test for f in self.folds)
        return float(np.sqrt(squared / total))

    @property
    def mae_starters(self) -> float:
        """MAE restricted to players who actually started.

        Reported separately because it is the honest number. Scored across the
        whole player pool, any model looks strong for a trivial reason: it
        predicts near-zero for the players who never play, and it is right.
        """
        total = sum(f.n_starters for f in self.folds)
        if total == 0:
            return float("nan")
        return sum(f.mae_starters * f.n_starters for f in self.folds) / total

    def summary(self) -> str:
        """One-line report, aligned for side-by-side comparison."""
        return (
            f"{self.name:<28} MAE {self.mae:5.3f}  RMSE {self.rmse:5.3f}  "
            f"MAE(starters) {self.mae_starters:5.3f}  folds {len(self.folds)}"
        )


def score_fold(
    actual: pd.Series, predicted: pd.Series, minutes: pd.Series
) -> tuple[float, float, float, int]:
    """Errors for one fold: overall MAE and RMSE, plus starters-only MAE.

    Args:
        actual: Observed values.
        predicted: Predicted values, indexed like `actual`.
        minutes: Minutes played, for the starters-only split.

    Returns:
        (mae, rmse, mae_starters, n_starters).
    """
    error = predicted - actual
    mae = float(error.abs().mean())
    rmse = float(np.sqrt((error**2).mean()))

    starters = minutes >= STARTER_MINUTES
    n_starters = int(starters.sum())
    mae_starters = float(error[starters].abs().mean()) if n_starters else float("nan")

    return mae, rmse, mae_starters, n_starters


@dataclass(frozen=True)
class Split:
    """How the walk-forward is cut.

    Args:
        min_train_gameweeks: Gameweeks that must exist before scoring starts.
        time_column: Column that orders the data. `round` within one season;
            `period` for a table spanning several, where four different
            gameweek 5s would otherwise collapse into one point in time.
    """

    min_train_gameweeks: int = MIN_TRAIN_GAMEWEEKS
    time_column: str = "round"


# The default cut: a single season, ordered by gameweek. Safe to share because
# Split is frozen.
BY_GAMEWEEK = Split()

# For a table spanning several seasons, built by src.features.build.
BY_PERIOD = Split(time_column="period")


def folds(
    frame: pd.DataFrame, split: Split = BY_GAMEWEEK
) -> Iterator[tuple[int, pd.DataFrame, pd.DataFrame]]:
    """Yield (gameweek, train, test) for each step of the walk-forward.

    Split out from walk_forward so that anything needing a different metric —
    a classifier's log loss, a calibration curve — iterates the *same* splits
    rather than re-implementing them slightly differently.

    Args:
        frame: Modelling table with a time column.
        split: How to cut the folds.

    Yields:
        The gameweek being scored, the rows strictly before it, and its rows.
    """
    if frame.empty or split.time_column not in frame.columns:
        return

    time = frame[split.time_column]

    for gameweek in sorted(time.dropna().unique()):
        train = frame[time < gameweek]
        test = frame[time == gameweek]

        # Not enough history behind this gameweek to train on yet.
        if train[split.time_column].nunique() < split.min_train_gameweeks or test.empty:
            continue

        yield int(gameweek), train, test


def walk_forward(
    frame: pd.DataFrame,
    predict: object,
    name: str,
    *,
    target: str = "total_points",
    split: Split = BY_GAMEWEEK,
) -> EvaluationResult:
    """Evaluate a prediction function by sliding forward one gameweek at a time.

    Args:
        frame: Modelling table from src.features.build, with a time column.
        predict: Callable taking (train_frame, test_frame) and returning
            predictions for the test rows. Fitting happens inside, per fold,
            so no model ever sees data from after the gameweek it predicts.
        name: Label for the result.
        target: Column being predicted.
        split: How to cut the folds.

    Returns:
        The per-fold results and pooled metrics.
    """
    result = EvaluationResult(name=name)
    if frame.empty or split.time_column not in frame.columns:
        logger.warning("%s: nothing to evaluate", name)
        return result

    for gameweek, train, test in folds(frame, split):
        predicted = pd.Series(predict(train, test), index=test.index)  # type: ignore[operator]
        mae, rmse, mae_starters, n_starters = score_fold(
            test[target], predicted, test.get("minutes", pd.Series(0, index=test.index))
        )

        result.folds.append(
            FoldResult(
                gameweek=gameweek,
                n_train=len(train),
                n_test=len(test),
                mae=mae,
                rmse=rmse,
                mae_starters=mae_starters,
                n_starters=n_starters,
            )
        )

    return result


# --- Baselines -------------------------------------------------------------
#
# Deliberately dumb, and deliberately hard to beat. Any model that cannot
# clear these is not worth the complexity of running it.


def baseline_zero(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    """Predict nothing for everyone.

    Not a serious contender, but it calibrates the scale: roughly a quarter of
    the player pool scores zero in any given gameweek, so this does better than
    newcomers expect and is the floor any real model must clear comfortably.
    """
    return np.zeros(len(test))


def baseline_positional_mean(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    """Predict each position's historical mean points."""
    if "position" not in train.columns:
        return np.full(len(test), train["total_points"].mean())

    means = train.groupby("position")["total_points"].mean()
    overall = train["total_points"].mean()
    return test["position"].map(means).fillna(overall).to_numpy()


def baseline_last3(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    """Predict the player's own average over their last three gameweeks.

    The one to beat. It is what most managers do in their heads, it needs no
    fitting, and it already encodes both form and availability.
    """
    if "total_points_last3" not in test.columns:
        return np.full(len(test), train["total_points"].mean())

    fallback = train["total_points"].mean()
    return test["total_points_last3"].fillna(fallback).to_numpy()


BASELINES = {
    "zero": baseline_zero,
    "positional mean": baseline_positional_mean,
    "own last 3": baseline_last3,
}


def evaluate_baselines(
    frame: pd.DataFrame,
    *,
    baselines: dict | None = None,
    target: str = "total_points",
    split: Split = BY_GAMEWEEK,
) -> list[EvaluationResult]:
    """Run every baseline over the same walk-forward split.

    Args:
        frame: Modelling table from src.features.build.
        baselines: Name to predict-function mapping. Defaults to the points
            baselines in this module; the minutes model brings its own.
        target: Column being predicted.
        split: How to cut the folds.

    Returns:
        One result per baseline, best MAE first.
    """
    results = [
        walk_forward(frame, fn, name, target=target, split=split)
        for name, fn in (baselines or BASELINES).items()
    ]
    return sorted(results, key=lambda r: (np.isnan(r.mae), r.mae))
