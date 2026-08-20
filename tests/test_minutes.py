"""Tests for the minutes model.

Three things are worth defending here. The 60-minute boundary, because it is an
FPL scoring rule and an off-by-one silently mislabels every substitute. The
three-column probability output, because a fold that happens to contain no
cameos must not change the shape of what downstream code receives. And the
all-null feature case, which is not hypothetical: defensive_contribution did
not exist before 2025-26, so every fold trained on earlier seasons meets it.
"""

import numpy as np
import pandas as pd
import pytest

from src.models.evaluate import Split
from src.models.minutes import (
    CLASS_NAMES,
    FULL_MINUTES,
    MinutesModel,
    baseline_last_match,
    baseline_probability_full,
    evaluate_model,
    minute_class,
    minutes_predictor,
)

FEATURES = ["minutes_last3", "minutes_last", "games_played"]


def minutes_frame(gameweeks: int = 12, players: int = 60) -> pd.DataFrame:
    """A modelling table with a learnable minutes signal.

    Players fall into three groups on purpose — nailed, rotated, fringe — so
    the model has something real to find and the three outcome classes are all
    populated.
    """
    rng = np.random.default_rng(7)
    rows = []

    for player in range(players):
        group = player % 3
        for gameweek in range(1, gameweeks + 1):
            if group == 0:
                minutes = int(rng.choice([90, 88, 75], p=[0.7, 0.2, 0.1]))
            elif group == 1:
                minutes = int(rng.choice([90, 25, 0], p=[0.4, 0.3, 0.3]))
            else:
                minutes = int(rng.choice([0, 12], p=[0.85, 0.15]))

            rows.append(
                {
                    "player_id": player,
                    "round": gameweek,
                    "period": gameweek,
                    "position": ["GKP", "DEF", "MID", "FWD"][player % 4],
                    "minutes": minutes,
                }
            )

    frame = pd.DataFrame(rows)
    grouped = frame.groupby("player_id", sort=False)
    previous = grouped["minutes"].shift(1)

    frame["minutes_last"] = previous
    frame["minutes_last3"] = previous.groupby(frame["player_id"]).transform(
        lambda s: s.rolling(3, min_periods=1).mean()
    )
    frame["games_played"] = grouped.cumcount()

    return frame[frame["games_played"] > 0].reset_index(drop=True)


@pytest.mark.parametrize(
    ("minutes", "expected"),
    [(0, 0), (1, 1), (59, 1), (60, 2), (90, 2)],
)
def test_minute_class_splits_on_the_scoring_threshold(minutes, expected):
    """60 minutes is the second appearance point, so it belongs to `full`."""
    assert minute_class(pd.Series([minutes])).iloc[0] == expected


def test_full_minutes_matches_the_game_rule():
    assert FULL_MINUTES == 60


def test_probabilities_are_three_columns_that_sum_to_one():
    frame = minutes_frame()
    model = MinutesModel(FEATURES).fit(frame)
    proba = model.predict_proba(frame)

    assert list(proba.columns) == list(CLASS_NAMES)
    np.testing.assert_allclose(proba.sum(axis=1), 1.0, atol=1e-9)


def test_missing_class_still_produces_its_column():
    """A fold with no cameos must not change the shape of the output."""
    frame = minutes_frame()
    no_cameos = frame[(frame["minutes"] == 0) | (frame["minutes"] >= FULL_MINUTES)]

    proba = MinutesModel(FEATURES).fit(no_cameos).predict_proba(frame)

    assert list(proba.columns) == list(CLASS_NAMES)
    assert (proba["cameo"] == 0).all()


def test_all_null_features_are_dropped_rather_than_crashing():
    """defensive_contribution is null before 2025-26 — that fold must still fit."""
    frame = minutes_frame()
    frame["never_recorded"] = np.nan

    model = MinutesModel([*FEATURES, "never_recorded"]).fit(frame)

    assert "never_recorded" not in model.fitted_features_
    assert len(model.predict_proba(frame)) == len(frame)


def test_conditional_minutes_are_learned_not_assumed():
    """A full appearance is worth what the data says, not a flat 90."""
    frame = minutes_frame()
    model = MinutesModel(FEATURES).fit(frame)

    full = frame.loc[frame["minutes"] >= FULL_MINUTES, "minutes"].mean()
    assert model.class_minutes_[2] == pytest.approx(full)
    assert model.class_minutes_[0] == 0.0


def test_expected_minutes_is_the_probability_weighted_mean():
    frame = minutes_frame()
    model = MinutesModel(FEATURES).fit(frame)
    proba = model.predict_proba(frame)

    expected = sum(
        proba[name].to_numpy() * model.class_minutes_[i] for i, name in enumerate(CLASS_NAMES)
    )
    np.testing.assert_allclose(model.expected_minutes(frame), expected)


def test_expected_minutes_stays_inside_the_possible_range():
    frame = minutes_frame()
    predicted = MinutesModel(FEATURES).fit(frame).expected_minutes(frame)

    assert predicted.min() >= 0
    assert predicted.max() <= 90


def test_model_separates_nailed_starters_from_fringe_players():
    """A sanity check that the thing learns anything at all."""
    frame = minutes_frame()
    train = frame[frame["round"] < 9]
    test = frame[frame["round"] == 9].copy()

    test["predicted"] = MinutesModel(FEATURES).fit(train).expected_minutes(test)
    nailed = test[test["player_id"] % 3 == 0]["predicted"].mean()
    fringe = test[test["player_id"] % 3 == 2]["predicted"].mean()

    assert nailed > fringe + 30


def test_predictor_adapter_returns_one_prediction_per_test_row():
    frame = minutes_frame()
    predict = minutes_predictor(FEATURES)

    predicted = predict(frame[frame["round"] < 8], frame[frame["round"] == 8])

    assert len(predicted) == (frame["round"] == 8).sum()


def test_evaluate_model_scores_every_row_it_predicts():
    """The two reports must describe the same folds — they come from one pass."""
    frame = minutes_frame()
    split = Split(min_train_gameweeks=8, time_column="round")

    errors, probabilities = evaluate_model(frame, FEATURES, split=split)

    assert errors.folds
    assert probabilities.n == sum(fold.n_test for fold in errors.folds)


def test_evaluate_model_on_an_empty_frame_reports_nothing():
    errors, probabilities = evaluate_model(pd.DataFrame(), FEATURES)

    assert errors.folds == []
    assert probabilities.n == 0


def test_calibration_buckets_cover_only_populated_ranges():
    frame = minutes_frame()
    _errors, probabilities = evaluate_model(
        frame, FEATURES, split=Split(min_train_gameweeks=8, time_column="round")
    )

    assert probabilities.calibration
    assert all(count > 0 for _predicted, _observed, count in probabilities.calibration)


def test_last_match_baseline_uses_the_lagged_column():
    frame = minutes_frame()
    test = frame[frame["round"] == 6]

    predicted = baseline_last_match(frame[frame["round"] < 6], test)

    np.testing.assert_allclose(predicted, test["minutes_last"].to_numpy())


def test_naive_probability_baseline_reads_recent_starts():
    """The probability side needs a fair comparison, not a coin flip."""
    test = pd.DataFrame({"started_last3": [1.0, 0.0, 0.5, np.nan]})

    np.testing.assert_allclose(baseline_probability_full(test), [1.0, 0.0, 0.5, 0.0])


def test_naive_probability_baseline_falls_back_when_starts_are_missing():
    """Seasons without a `starts` column still get a probability, not a crash."""
    test = pd.DataFrame({"minutes_share_last3": [0.8, 0.2]})

    np.testing.assert_allclose(baseline_probability_full(test), [0.8, 0.2])
