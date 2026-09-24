"""Match odds from expected goals: pinned against closed forms."""

import math

import pytest

from src.models.match import match_odds, score_grid


def test_the_outcomes_are_a_whole():
    odds = match_odds(1.7, 0.9)
    assert odds["home_win"] + odds["draw"] + odds["away_win"] == pytest.approx(1.0)


def test_equal_sides_are_equally_likely_to_win():
    odds = match_odds(1.3, 1.3)
    assert odds["home_win"] == pytest.approx(odds["away_win"])


def test_a_clean_sheet_is_the_chance_the_opponent_scores_nothing():
    odds = match_odds(1.8, 0.8)
    assert odds["home_clean_sheet"] == pytest.approx(math.exp(-0.8), rel=1e-6)
    assert odds["away_clean_sheet"] == pytest.approx(math.exp(-1.8), rel=1e-6)


def test_both_teams_score_is_the_product_of_each_scoring():
    odds = match_odds(1.8, 0.8)
    expected = (1 - math.exp(-1.8)) * (1 - math.exp(-0.8))
    assert odds["btts"] == pytest.approx(expected, rel=1e-6)


def test_the_likeliest_score_between_two_poor_attacks_is_goalless_or_one_nil():
    home, away, _ = match_odds(0.6, 0.5)["scores"][0]
    assert (home, away) == (0, 0)


def test_the_grid_is_a_probability_distribution():
    assert score_grid(2.5, 3.1).sum() == pytest.approx(1.0)
