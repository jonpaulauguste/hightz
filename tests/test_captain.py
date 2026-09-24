"""The captaincy simulation.

Its one non-negotiable property: averaged over enough draws it must land on
the Scout's expected points. If it does not, the haul and blank chances are
describing a different game from the one the page ranks by.
"""

import numpy as np
import pandas as pd
import pytest

from src.models.captain import BLANK, HAUL, simulate, summarise
from src.models.scout import Context, expected_points

CONTEXT = Context(mean_team_xg=1.4, mean_team_xgc=1.4)


def projected(**overrides) -> pd.DataFrame:
    """One fixture, run through the Scout so every column the simulation reads exists."""
    base = {
        "position": "FWD",
        "p60": 0.9,
        "p_play": 0.95,
        "xg90": 0.7,
        "xa90": 0.2,
        "dc90": 3.0,
        "saves90": 0.0,
        "bonus_rate": 0.8,
        "team_xg": 1.8,
        "team_xgc": 1.1,
        "opponent_xg": 1.2,
        "opponent_xgc": 1.6,
        "is_home": 1,
    }
    return expected_points(pd.DataFrame([{**base, **overrides}]), CONTEXT)


@pytest.mark.parametrize(
    "overrides",
    [
        {"position": "FWD"},
        {"position": "MID", "xg90": 0.35, "xa90": 0.3, "dc90": 9.0},
        {"position": "DEF", "xg90": 0.08, "xa90": 0.1, "dc90": 11.0, "bonus_rate": 0.4},
        {"position": "GKP", "xg90": 0.0, "xa90": 0.0, "saves90": 3.2, "bonus_rate": 0.3},
    ],
)
def test_the_simulated_mean_is_the_scouts_expected_points(overrides):
    row = projected(**overrides)
    points = simulate(row, draws=200_000)

    assert points.mean() == pytest.approx(row["xp"].iloc[0], rel=0.03)


def test_a_double_gameweek_is_both_matches():
    single = projected()
    double = pd.concat([single, single], ignore_index=True)

    assert simulate(double, draws=100_000).mean() == pytest.approx(
        2 * single["xp"].iloc[0], rel=0.03
    )


def test_a_player_who_will_not_play_scores_nothing():
    points = simulate(projected(p60=0.0, p_play=0.0))
    assert np.all(points == 0)


def test_points_are_whole_numbers():
    """FPL never awards half a point, and nor should the simulation."""
    points = simulate(projected())
    assert np.all(points == np.round(points))


def test_the_same_seed_gives_the_same_page():
    row = projected()
    assert np.array_equal(simulate(row, seed=3), simulate(row, seed=3))


def test_summary_counts_hauls_and_blanks_at_their_lines():
    points = np.array([0, 1, 2, 3, 9, 10, 11, 20])
    summary = summarise(points)

    assert summary["p_haul"] == pytest.approx(3 / 8)  # 10, 11, 20
    assert summary["p_blank"] == pytest.approx(3 / 8)  # 0, 1, 2
    assert HAUL == 10 and BLANK == 2
