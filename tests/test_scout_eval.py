"""Scoring the scout's shortlist against the alternatives.

The scorecard is how the scout is judged, so its rules are pinned here: a pick
who does not feature scores zero, and a baseline with no information scores
nothing rather than borrowing the scout's answer.
"""

import math

import pandas as pd

from src.models.scout_eval import score_gameweek


def test_a_pick_who_does_not_feature_scores_zero():
    xp = pd.Series({1: 6.0, 2: 5.0, 3: 1.0})
    actual = pd.Series({1: 8, 3: 2})  # player 2 never came off the bench

    result = score_gameweek(xp, actual, {}, shortlist=2)

    assert result["scout"] == 4.0  # (8 + 0) / 2
    assert result["scout_xp"] == 5.5


def test_the_league_mean_covers_the_whole_pool():
    xp = pd.Series({1: 6.0, 2: 5.0, 3: 1.0, 4: 0.5})
    actual = pd.Series({1: 8, 3: 4})

    result = score_gameweek(xp, actual, {}, shortlist=1)

    assert result["league"] == 3.0  # (8 + 0 + 4 + 0) / 4


def test_a_baseline_picks_by_its_own_ranking():
    xp = pd.Series({1: 6.0, 2: 5.0, 3: 1.0})
    actual = pd.Series({1: 2, 2: 2, 3: 12})
    so_far = pd.Series({3: 40, 1: 10, 2: 5})

    result = score_gameweek(xp, actual, {"points so far": so_far}, shortlist=1)

    assert result["scout"] == 2.0
    assert result["points so far"] == 12.0


def test_a_baseline_only_picks_from_the_pool():
    """A player the scout could not have named cannot be the baseline's pick."""
    xp = pd.Series({1: 6.0, 2: 5.0})
    actual = pd.Series({1: 3, 2: 7, 99: 20})
    ranking = pd.Series({99: 100, 2: 50})

    result = score_gameweek(xp, actual, {"ranked": ranking}, shortlist=1)

    assert result["ranked"] == 7.0


def test_an_empty_baseline_is_nan_not_zero():
    """Gameweek one has no points so far; that is missing, not a score of zero."""
    xp = pd.Series({1: 6.0, 2: 5.0})
    actual = pd.Series({1: 3})

    result = score_gameweek(xp, actual, {"points so far": pd.Series(dtype=float)})

    assert math.isnan(result["points so far"])
