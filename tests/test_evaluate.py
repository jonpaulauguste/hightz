"""Tests for walk-forward evaluation.

The important one is `test_no_fold_trains_on_its_own_future`. Everything else
here checks arithmetic; that one checks the property that makes the metrics
mean anything at all.
"""

import numpy as np
import pandas as pd
import pytest

from src.models.evaluate import (
    EvaluationResult,
    FoldResult,
    Split,
    baseline_last3,
    baseline_zero,
    evaluate_baselines,
    walk_forward,
)


def modelling_frame(gameweeks: int = 8, players: int = 4) -> pd.DataFrame:
    """A small modelling table with the columns the evaluator expects."""
    rng = np.random.default_rng(0)
    rows = []
    for player in range(1, players + 1):
        # Every fourth player never features. Modelled explicitly because a
        # player who does not play scores zero — a fixture that gives them
        # random points would make the starters-only metric meaningless.
        plays = player % 4 != 0
        for gw in range(1, gameweeks + 1):
            rows.append(
                {
                    "player_id": player,
                    "round": gw,
                    "position": ["GKP", "DEF", "MID", "FWD"][player % 4],
                    "total_points": int(rng.integers(0, 13)) if plays else 0,
                    "total_points_last3": float(rng.integers(0, 9)) if plays else 0.0,
                    "minutes": 90 if plays else 0,
                }
            )
    return pd.DataFrame(rows)


def test_no_fold_trains_on_its_own_future():
    """Every training set must lie strictly before the gameweek being scored.

    Asserted by inspecting what the predict function is handed, rather than by
    trusting the loop that builds it. A walk-forward that quietly includes the
    test gameweek in training reports excellent numbers and means nothing.
    """
    frame = modelling_frame()
    seen: list[tuple[int, int]] = []

    def spy(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
        scored = int(test["round"].iloc[0])
        # Record the latest gameweek visible in training against the one being
        # predicted, for every fold.
        seen.append((scored, int(train["round"].max())))
        return np.zeros(len(test))

    walk_forward(frame, spy, "spy")

    assert seen, "no folds ran"
    for scored, latest_train in seen:
        assert latest_train < scored, f"fold for GW{scored} trained on data up to GW{latest_train}"


def test_each_fold_scores_exactly_one_gameweek():
    frame = modelling_frame()
    rounds: list[int] = []

    def spy(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
        rounds.append(test["round"].nunique())
        return np.zeros(len(test))

    walk_forward(frame, spy, "spy")
    assert rounds and all(n == 1 for n in rounds)


def test_early_gameweeks_are_skipped_until_enough_history():
    """Scoring GW1 against nothing would be meaningless, so it is not scored."""
    frame = modelling_frame(gameweeks=8)
    result = walk_forward(frame, baseline_zero, "zero", split=Split(min_train_gameweeks=3))

    assert result.folds
    assert min(f.gameweek for f in result.folds) >= 4


def test_zero_baseline_mae_equals_mean_points():
    """A sanity anchor: predicting zero has an MAE of the mean actual value."""
    frame = modelling_frame()
    result = walk_forward(frame, baseline_zero, "zero")

    scored = frame[frame["round"] >= min(f.gameweek for f in result.folds)]
    assert result.mae == pytest.approx(scored["total_points"].mean(), abs=1e-9)


def test_pooled_mae_weights_folds_by_size():
    """Uneven folds must not be averaged as if they were equal."""
    result = EvaluationResult(name="x")
    result.folds = [
        FoldResult(4, 0, 10, mae=1.0, rmse=1.0, mae_starters=1.0, n_starters=10),
        FoldResult(5, 0, 90, mae=2.0, rmse=2.0, mae_starters=2.0, n_starters=90),
    ]
    # 90 rows at 2.0 should dominate 10 rows at 1.0.
    assert result.mae == pytest.approx((1.0 * 10 + 2.0 * 90) / 100)


def test_starters_metric_ignores_non_players():
    """The starters-only figure must exclude anyone who did not play."""
    frame = modelling_frame()
    result = walk_forward(frame, baseline_zero, "zero")

    # Players with 0 minutes score 0 and are trivially predicted, so the
    # starters-only error must be the larger of the two.
    assert result.mae_starters > result.mae


def test_last3_baseline_uses_the_lagged_column():
    frame = modelling_frame()
    test = frame[frame["round"] == 5]
    predicted = baseline_last3(frame[frame["round"] < 5], test)

    np.testing.assert_allclose(predicted, test["total_points_last3"].to_numpy())


def test_evaluate_baselines_is_sorted_best_first():
    results = evaluate_baselines(modelling_frame())
    maes = [r.mae for r in results]
    assert maes == sorted(maes)


def test_empty_frame_evaluates_to_nothing():
    """Pre-season state: no history, no folds, no crash."""
    result = walk_forward(pd.DataFrame(), baseline_zero, "zero")
    assert result.folds == []
    assert np.isnan(result.mae)
