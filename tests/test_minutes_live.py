"""Tests for the minutes model in the live Scout (Experiment 9)."""

import pandas as pd

from src.features.build import (
    add_availability_features,
    add_fixture_features,
    add_lagged_features,
    feature_columns,
)
from src.models.minutes_live import next_rows, predict_next
from src.models.scout_eval import override_minutes


def played(minutes: list[int], player_id: int = 7) -> pd.DataFrame:
    """One player's matches, shaped like load_gameweeks()."""
    n = len(minutes)
    return pd.DataFrame(
        {
            "player_id": player_id,
            "position": "MID",
            "team_id": 3,
            "round": range(1, n + 1),
            "fixture_id": range(1, n + 1),
            "minutes": minutes,
            "starts": [int(m >= 60) for m in minutes],
            "total_points": [2] * n,
            "was_home": [i % 2 == 0 for i in range(n)],
            "team_h_difficulty": 3,
            "team_a_difficulty": 3,
        }
    )


def test_the_next_match_row_has_the_features_a_real_row_would_have():
    """Built by the same code as training rows, so the model sees the same thing."""
    history = played([90, 90, 0, 75])
    upcoming = pd.DataFrame({"team_id": [3], "is_home": [1], "opponent_difficulty": [4]})
    predicted = next_rows(history, upcoming).iloc[0]

    # The same player with his fifth match actually played: its features must
    # match, because every one of them is built only from the matches before.
    real = played([90, 90, 0, 75, 90])
    real = add_fixture_features(add_availability_features(add_lagged_features(real)))
    fifth = real[real["round"] == 5].iloc[0]

    lagged = [c for c in feature_columns(real) if c not in {"is_home", "opponent_difficulty"}]
    for column in lagged:
        assert predicted[column] == fifth[column] or (
            pd.isna(predicted[column]) and pd.isna(fifth[column])
        ), column
    assert predicted["minutes_last"] == 75
    assert predicted["is_home"] == 1
    assert predicted["opponent_difficulty"] == 4


def test_the_model_overrides_the_heuristic_only_where_it_has_a_figure():
    rates = pd.DataFrame({"player_key": [1, 2], "p60": [0.5, 0.4], "p_play": [0.65, 0.55]})
    model = pd.DataFrame({"player_key": [1], "p60": [0.9], "p_play": [0.85]})
    out = override_minutes(rates, model).set_index("player_key")
    assert out.loc[1, "p60"] == 0.9
    # Starting implies playing: P(plays) is never below P(60+).
    assert out.loc[1, "p_play"] == 0.9
    assert out.loc[2, "p60"] == 0.4


def test_without_the_archive_the_scout_keeps_its_heuristic(db):
    assert predict_next(db).empty
