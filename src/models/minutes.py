"""Predicting how long a player will be on the pitch.

**Why minutes come before points.** The EDA found that season-over-season
points correlation is 0.59 across all players but only 0.37 once you restrict
to regular starters. Most of what looks like predictable scoring in FPL is
really the answer to a simpler question: *did they play?* So that is the
question modelled first, and points are built on top of it.

**Why a classifier and not a regressor.** Minutes are not a smooth quantity.
Across 2022-26 the distribution is three lumps: 61% of player-gameweeks are
zero, 12% are a cameo, 26% are a full match. A regressor fitting the
conditional mean predicts about 40 minutes for a rotation risk — a value that
almost never actually occurs, and one that tells you nothing about the thing
FPL scoring cares about, which is the 60-minute threshold for the second
appearance point.

So the model predicts a *distribution* over three outcomes:

    out    0 minutes      — not in the squad, or an unused substitute
    cameo  1-59 minutes   — one appearance point
    full   60+ minutes    — two appearance points, and the platform for the rest

Expected minutes are then recovered as a probability-weighted average of the
outcomes, with the conditional means learned from the training fold rather than
assumed. That gives both things downstream needs: a number for expected minutes,
and the probability of clearing 60, which is what expected points depends on.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

from src.models.evaluate import (
    BY_GAMEWEEK,
    EvaluationResult,
    FoldResult,
    Split,
    folds,
    score_fold,
)

logger = logging.getLogger(__name__)

# The FPL scoring threshold, not an arbitrary cut: 60 minutes is where the
# second appearance point lands.
FULL_MINUTES = 60

OUT, CAMEO, FULL = 0, 1, 2
CLASS_NAMES = ("out", "cameo", "full")

# Fallback conditional means, used only when a training fold contains no
# examples of a class at all. Taken from 2025-26: cameos average 22 minutes,
# full appearances 85.
FALLBACK_MEANS = {OUT: 0.0, CAMEO: 22.0, FULL: 85.0}

TARGET = "minutes"

# Position matters enormously here and barely at all for points: a fit
# goalkeeper plays 90 minutes or none, while a forward is the most rotated
# position on the pitch. Encoded as a number because the trees only ever split
# on it, so the ordering carries no meaning and needs none.
POSITION_CODES = {"GKP": 0, "DEF": 1, "MID": 2, "FWD": 3}


# The booster's settings. Experiment 11 tuned these over a small grid: a
# slower, smaller model beat the old 0.06 / 31 leaves. See docs/model-log.md.
HYPERPARAMETERS = {
    "max_iter": 200,
    "learning_rate": 0.03,
    "max_leaf_nodes": 15,
    "min_samples_leaf": 40,
    "l2_regularization": 1.0,
}


def minute_class(minutes: pd.Series) -> pd.Series:
    """Bucket minutes into out / cameo / full.

    Args:
        minutes: Minutes played in a gameweek.

    Returns:
        Integer class per row: 0 out, 1 cameo, 2 full.
    """
    return pd.Series(
        np.select([minutes >= FULL_MINUTES, minutes > 0], [FULL, CAMEO], default=OUT),
        index=minutes.index,
        dtype=int,
    )


class MinutesModel:
    """Gradient-boosted classifier over the three minutes outcomes.

    HistGradientBoostingClassifier is used rather than a linear model for one
    practical reason: it takes NaN natively. Early-season rows genuinely have
    no six-game history, and imputing a zero there would tell the model a
    player *did not play*, when the truth is that nobody knows yet.
    """

    def __init__(
        self, features: list[str], random_state: int = 0, params: dict | None = None
    ) -> None:
        """Set up an unfitted model.

        Args:
            features: Column names to train on. Must be backward-looking —
                see src.features.build for how that is enforced.
            random_state: Seed, so a re-run reproduces the same numbers.
            params: Overrides for HYPERPARAMETERS, for tuning.
        """
        self.features = features
        self.classifier = HistGradientBoostingClassifier(
            **{**HYPERPARAMETERS, **(params or {})},
            early_stopping=False,
            random_state=random_state,
        )
        self.class_minutes_: dict[int, float] = dict(FALLBACK_MEANS)
        self.classes_: np.ndarray = np.array([OUT, CAMEO, FULL])
        self.fitted_features_: list[str] = list(features)

    def _design(self, frame: pd.DataFrame) -> pd.DataFrame:
        """Feature matrix: the lagged columns, plus position where available."""
        design = frame[self.fitted_features_].copy()

        if "position" in frame.columns:
            design["position_code"] = frame["position"].map(POSITION_CODES).astype(float)

        return design

    def fit(self, train: pd.DataFrame) -> MinutesModel:
        """Fit on one training fold.

        Args:
            train: Rows strictly before the gameweek being predicted.

        Returns:
            Self, fitted.
        """
        labels = minute_class(train[TARGET])

        # A column that is null for every training row cannot be split on, and
        # the binner errors rather than ignoring it. This happens for real:
        # defensive_contribution only started being recorded in 2025-26, so
        # every fold trained on earlier seasons sees it as entirely absent.
        self.fitted_features_ = [column for column in self.features if train[column].notna().any()]
        dropped = sorted(set(self.features) - set(self.fitted_features_))
        if dropped:
            logger.debug("no data in this fold for: %s", ", ".join(dropped))

        self.classifier.fit(self._design(train), labels)
        self.classes_ = self.classifier.classes_

        # Learn what a cameo and a full match are actually worth in this
        # sample rather than assuming 90: substitutions, red cards and
        # stoppage time all move it, and it drifts between seasons.
        observed = train.groupby(labels)[TARGET].mean()
        self.class_minutes_ = {
            cls: float(observed.get(cls, FALLBACK_MEANS[cls])) for cls in (OUT, CAMEO, FULL)
        }

        return self

    def predict_proba(self, frame: pd.DataFrame) -> pd.DataFrame:
        """Probability of each outcome.

        Args:
            frame: Rows to predict, carrying the same feature columns.

        Returns:
            One column per class in CLASS_NAMES, indexed like `frame`. Classes
            absent from the training fold come back as zero rather than
            missing, so the columns are always the same three.
        """
        raw = self.classifier.predict_proba(self._design(frame))
        result = pd.DataFrame(0.0, index=frame.index, columns=list(CLASS_NAMES))

        for position, cls in enumerate(self.classes_):
            result[CLASS_NAMES[cls]] = raw[:, position]

        return result

    def expected_minutes(self, frame: pd.DataFrame) -> np.ndarray:
        """Probability-weighted expected minutes.

        Args:
            frame: Rows to predict.

        Returns:
            Expected minutes per row.
        """
        proba = self.predict_proba(frame)
        return sum(
            proba[CLASS_NAMES[cls]].to_numpy() * self.class_minutes_[cls]
            for cls in (OUT, CAMEO, FULL)
        )

    def probability_of_starting(self, frame: pd.DataFrame) -> np.ndarray:
        """Probability of reaching 60 minutes — the second appearance point.

        Args:
            frame: Rows to predict.

        Returns:
            P(minutes >= 60) per row.
        """
        return self.predict_proba(frame)[CLASS_NAMES[FULL]].to_numpy()


def minutes_predictor(features: list[str], random_state: int = 0) -> object:
    """Adapt MinutesModel to the (train, test) signature walk_forward expects.

    Fitting happens inside the returned function, once per fold, which is what
    keeps a model from ever seeing the gameweek it is predicting.

    Args:
        features: Column names to train on.
        random_state: Seed.

    Returns:
        A callable suitable for src.models.evaluate.walk_forward.
    """

    def predict(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
        return MinutesModel(features, random_state).fit(train).expected_minutes(test)

    return predict


# --- Baselines -------------------------------------------------------------
#
# The bar the model has to clear. "What did he do last week" is a real strategy
# that real managers use, and it is not easy to beat.


def baseline_last_match(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    """Predict last week's minutes."""
    if "minutes_last" not in test.columns:
        return np.full(len(test), train[TARGET].mean())
    return test["minutes_last"].fillna(train[TARGET].mean()).to_numpy()


def baseline_last3(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    """Predict the player's mean minutes over their last three gameweeks."""
    if "minutes_last3" not in test.columns:
        return np.full(len(test), train[TARGET].mean())
    return test["minutes_last3"].fillna(train[TARGET].mean()).to_numpy()


def baseline_positional_mean(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    """Predict each position's mean minutes."""
    if "position" not in train.columns:
        return np.full(len(test), train[TARGET].mean())

    means = train.groupby("position")[TARGET].mean()
    return test["position"].map(means).fillna(train[TARGET].mean()).to_numpy()


def baseline_probability_full(test: pd.DataFrame) -> np.ndarray:
    """Naive P(60+ minutes): the share of their last three games a player started.

    The probability side needs a baseline as much as the point estimate does.
    Comparing a calibrated model against a hard yes/no rule flatters it — of
    course a probability beats a coin flip on Brier score. This is the fair
    comparison: a real probability, from the same lagged data, computed by
    counting rather than fitting.

    Args:
        test: Rows to predict, ideally carrying `started_last3`.

    Returns:
        P(60+) per row, in [0, 1].
    """
    if "started_last3" in test.columns:
        return test["started_last3"].fillna(0.0).clip(0, 1).to_numpy()

    if "minutes_share_last3" in test.columns:
        return test["minutes_share_last3"].fillna(0.0).clip(0, 1).to_numpy()

    return np.zeros(len(test))


MINUTES_BASELINES = {
    "last match": baseline_last_match,
    "own last 3": baseline_last3,
    "positional mean": baseline_positional_mean,
}


# --- Probability quality ---------------------------------------------------
#
# MAE in minutes says how close the expected value is. It says nothing about
# whether the probabilities are honest, and a model whose "80% certain" is
# right 60% of the time will wreck a captaincy decision while scoring well on
# MAE. These are the metrics that catch that.


@dataclass
class ProbabilityResult:
    """How well-calibrated the three-way probabilities are."""

    name: str
    n: int = 0
    log_loss: float = 0.0
    brier_full: float = 0.0
    brier_baseline: float = float("nan")
    accuracy: float = 0.0
    # (predicted probability bucket, observed rate, count) for the 60+ class.
    calibration: list[tuple[float, float, int]] = field(default_factory=list)

    def summary(self) -> str:
        """One-line report."""
        return (
            f"{self.name:<24} log loss {self.log_loss:5.3f}  "
            f"Brier(60+) {self.brier_full:5.3f}  vs naive {self.brier_baseline:5.3f}  "
            f"accuracy {self.accuracy:5.1%}  n {self.n:,}"
        )


def _log_loss(actual: np.ndarray, proba: np.ndarray) -> float:
    """Multi-class log loss, clipped so a confident miss is finite."""
    clipped = np.clip(proba, 1e-15, 1.0)
    return float(-np.log(clipped[np.arange(len(actual)), actual]).mean())


def _calibration(probability: np.ndarray, outcome: np.ndarray, bins: int = 10) -> list:
    """Observed rate against predicted probability, in equal-width buckets."""
    edges = np.linspace(0, 1, bins + 1)
    buckets = np.clip(np.digitize(probability, edges[1:-1]), 0, bins - 1)

    return [
        (
            float((edges[b] + edges[b + 1]) / 2),
            float(outcome[buckets == b].mean()),
            int((buckets == b).sum()),
        )
        for b in range(bins)
        if (buckets == b).any()
    ]


def evaluate_model(
    frame: pd.DataFrame,
    features: list[str],
    *,
    split: Split = BY_GAMEWEEK,
    name: str = "minutes model",
) -> tuple[EvaluationResult, ProbabilityResult]:
    """Walk-forward the model, scoring both its point estimate and its probabilities.

    Both come out of one pass. Fitting twice — once for MAE, once for log loss —
    would double the cost and, worse, allow the two reports to describe two
    different sets of fitted models.

    Args:
        frame: Modelling table from src.features.build.
        features: Column names to train on.
        split: How to cut the folds — the same cuts walk_forward uses.
        name: Label for the results.

    Returns:
        (error metrics on expected minutes, probability metrics on the classes).
    """
    errors = EvaluationResult(name=name)
    actual: list[np.ndarray] = []
    predicted: list[np.ndarray] = []
    naive: list[np.ndarray] = []

    for gameweek, train, test in folds(frame, split):
        model = MinutesModel(features).fit(train)
        proba = model.predict_proba(test)

        expected = pd.Series(
            sum(
                proba[CLASS_NAMES[cls]].to_numpy() * model.class_minutes_[cls]
                for cls in (OUT, CAMEO, FULL)
            ),
            index=test.index,
        )
        mae, rmse, mae_starters, n_starters = score_fold(test[TARGET], expected, test[TARGET])

        errors.folds.append(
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

        actual.append(minute_class(test[TARGET]).to_numpy())
        predicted.append(proba.to_numpy())
        naive.append(baseline_probability_full(test))

    if not actual:
        logger.warning("%s: no folds to evaluate", name)
        return errors, ProbabilityResult(name=name)

    truth = np.concatenate(actual)
    proba = np.concatenate(predicted)
    full = (truth == FULL).astype(float)

    return errors, ProbabilityResult(
        name=name,
        n=len(truth),
        log_loss=_log_loss(truth, proba),
        brier_full=float(((proba[:, FULL] - full) ** 2).mean()),
        brier_baseline=float(((np.concatenate(naive) - full) ** 2).mean()),
        accuracy=float((proba.argmax(axis=1) == truth).mean()),
        calibration=_calibration(proba[:, FULL], full),
    )
