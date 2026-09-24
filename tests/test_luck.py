"""Luck: what players and defences got, against what their chances were worth.

Every number on the luck page comes out of these functions, and most of the
ways they could go wrong produce a plausible-looking list — so the rules are
pinned with hand-computable cases.
"""

import math

import numpy as np
import pandas as pd
import pytest

from src.features.luck import (
    assist_ratio,
    clean_sheet_tail,
    last_rounds,
    player_returns,
    poisson_pmf,
    recorded,
    returns_tail,
    team_defence,
    team_matches,
)


def player_row(key, position="MID", **stats):
    """One player-match; `stats` overrides goals, assists, xg, xa, minutes, rnd."""
    values = {"minutes": 90, "goals": 0, "assists": 0, "xg": 0.0, "xa": 0.0, "rnd": 1} | stats
    return {
        "player_key": key,
        "position": position,
        "minutes": values["minutes"],
        "goals_scored": values["goals"],
        "assists": values["assists"],
        "expected_goals": values["xg"],
        "expected_assists": values["xa"],
        "round": values["rnd"],
    }


class TestPoisson:
    """The distribution every tail probability is built on."""

    def test_the_pmf_matches_the_formula(self):
        pmf = poisson_pmf(1.5, 5)
        expected = [math.exp(-1.5) * 1.5**k / math.factorial(k) for k in range(5)]
        assert pmf == pytest.approx(expected)

    def test_a_big_rate_does_not_overflow(self):
        """A full season of a striker's chances; factorials would overflow."""
        assert poisson_pmf(25.0, 200).sum() == pytest.approx(1.0)


class TestReturnsTail:
    """How unusual a player's returns are, given his chances."""

    def test_one_goal_from_one_expected(self):
        at_least, at_most = returns_tail(1, 0, xg=1.0, xa=0.0, goal_points=4)

        assert at_least == pytest.approx(1 - math.exp(-1))
        assert at_most == pytest.approx(2 * math.exp(-1))

    def test_nothing_from_nothing_is_not_unusual_either_way(self):
        assert returns_tail(0, 0, xg=0.0, xa=0.0, goal_points=5) == (1.0, 1.0)

    def test_a_goal_from_no_chances_is_impossible(self):
        at_least, _ = returns_tail(1, 0, xg=0.0, xa=0.0, goal_points=5)
        assert at_least == 0.0

    def test_the_tails_overlap_only_at_the_observed_value(self):
        """P(>= x) + P(<= x) = 1 + P(= x), whatever the inputs."""
        at_least, at_most = returns_tail(2, 1, xg=1.3, xa=0.6, goal_points=5)
        # Points of 13 (two goals, one assist) can only be made that one way.
        exactly = poisson_pmf(1.3, 3)[2] * poisson_pmf(0.6, 2)[1]
        assert at_least + at_most == pytest.approx(1 + exactly)

    def test_more_returns_from_the_same_chances_is_rarer(self):
        two, _ = returns_tail(2, 0, xg=1.0, xa=0.0, goal_points=5)
        four, _ = returns_tail(4, 0, xg=1.0, xa=0.0, goal_points=5)
        assert four < two


class TestPlayerReturns:
    """Attacking points against what the chances were worth."""

    def test_a_defenders_goal_is_worth_more_than_a_forwards(self):
        rows = pd.DataFrame(
            [player_row(1, "DEF", goals=1, xg=0.5), player_row(2, "FWD", goals=1, xg=0.5)]
        )
        result = player_returns(rows, assist_ratio=1.0).set_index("player_key")

        assert result.loc[1, "gap"] == pytest.approx(6 - 3.0)
        assert result.loc[2, "gap"] == pytest.approx(4 - 2.0)

    def test_assists_are_measured_against_rescaled_xa(self):
        rows = pd.DataFrame([player_row(1, assists=2, xa=1.0)])
        result = player_returns(rows, assist_ratio=1.4).iloc[0]

        assert result["xa"] == 1.0
        assert result["xa_fpl"] == pytest.approx(1.4)
        assert result["gap"] == pytest.approx(2 * 3 - 1.4 * 3)

    def test_matches_on_the_bench_do_not_count(self):
        rows = pd.DataFrame([player_row(1, minutes=90, xg=0.4), player_row(1, minutes=0, rnd=2)])
        result = player_returns(rows, assist_ratio=1.0).iloc[0]

        assert result["minutes"] == 90

    def test_totals_add_up_over_matches(self):
        rows = pd.DataFrame(
            [
                player_row(1, goals=1, xg=0.3, rnd=1),
                player_row(1, goals=1, xg=0.2, rnd=2),
                player_row(1, goals=0, xg=0.5, rnd=3),
            ]
        )
        result = player_returns(rows, assist_ratio=1.0).iloc[0]

        assert result["goals"] == 2
        assert result["xg"] == pytest.approx(1.0)
        assert result["points"] == 10
        assert result["p_over"] < result["p_under"]


class TestCalibration:
    """Keeping missing data and generous assists from reading as luck."""

    def test_gameweeks_without_xg_are_dropped(self):
        """The first half of 2022-23 has xG columns full of zeros."""
        rows = pd.DataFrame(
            [
                {"season": "2022-23", "round": 1, "expected_goals": 0.0},
                {"season": "2022-23", "round": 1, "expected_goals": 0.0},
                {"season": "2022-23", "round": 20, "expected_goals": 0.4},
                {"season": "2022-23", "round": 20, "expected_goals": 0.0},
            ]
        )
        kept = recorded(rows)

        assert list(kept["round"]) == [20, 20]

    def test_the_assist_ratio_is_fpl_assists_per_xa(self):
        rows = pd.DataFrame({"assists": [3, 1], "expected_assists": [2.0, 1.0]})
        assert assist_ratio(rows) == pytest.approx(4 / 3)

    def test_no_xa_is_an_error_not_a_number(self):
        with pytest.raises(ValueError, match="calibrate"):
            assist_ratio(pd.DataFrame({"assists": [2], "expected_assists": [0.0]}))


def match_rows(fixture, home, away, rnd=1):
    """Two players per side, one on for 90 and one sub. Sides are (team, xg, conceded)."""
    rows = []
    for team, xg, conceded in (home, away):
        shared = {"fixture": fixture, "team": team, "round": rnd}
        rows.append(
            {**shared, "minutes": 90, "expected_goals": xg * 0.75, "goals_conceded": conceded}
        )
        rows.append({**shared, "minutes": 20, "expected_goals": xg * 0.25, "goals_conceded": 0})
    return rows


class TestTeamMatches:
    """One row per team per match, from player rows."""

    def test_xgc_is_the_opponents_xg(self):
        matches = team_matches(pd.DataFrame(match_rows(1, ("HUL", 0.4, 0), ("ARS", 2.2, 1))))
        result = matches.set_index("team")

        assert result.loc["HUL", "xgc"] == pytest.approx(2.2)
        assert result.loc["ARS", "xgc"] == pytest.approx(0.4)

    def test_conceded_comes_from_a_full_match_player(self):
        """Includes own goals, which summing the opponents' goals would miss."""
        matches = team_matches(pd.DataFrame(match_rows(1, ("HUL", 0.4, 0), ("ARS", 2.2, 1))))
        result = matches.set_index("team")

        assert result.loc["HUL", "clean_sheet"] == 1
        assert result.loc["ARS", "conceded"] == 1
        assert result.loc["ARS", "clean_sheet"] == 0

    def test_a_team_with_nobody_on_for_ninety_is_dropped(self):
        rows = pd.DataFrame(match_rows(1, ("HUL", 0.4, 0), ("ARS", 2.2, 1)))
        rows.loc[(rows["team"] == "HUL") & (rows["minutes"] == 90), "minutes"] = 85

        assert list(team_matches(rows)["team"]) == ["ARS"]

    def test_a_fixture_missing_one_side_is_dropped(self):
        """Its xgc would read as zero — a free clean sheet that never happened."""
        rows = pd.DataFrame(match_rows(1, ("HUL", 0.4, 0), ("ARS", 2.2, 1)))
        assert team_matches(rows[rows["team"] == "HUL"]).empty


class TestCleanSheetTail:
    """The exact chance of a run of clean sheets."""

    def test_two_coin_flips(self):
        assert clean_sheet_tail(np.array([0.5, 0.5]), 2) == pytest.approx((0.25, 1.0))
        assert clean_sheet_tail(np.array([0.5, 0.5]), 0) == pytest.approx((1.0, 0.25))

    def test_uneven_matches_are_handled_exactly(self):
        at_least, _ = clean_sheet_tail(np.array([0.9, 0.1]), 2)
        assert at_least == pytest.approx(0.09)


class TestTeamDefence:
    """Clean sheets against expectation, and the league ranks."""

    def test_expected_clean_sheets_are_poisson_zero(self):
        rows = match_rows(1, ("HUL", 0.4, 0), ("ARS", 2.2, 1)) + match_rows(
            2, ("HUL", 1.0, 0), ("MCI", 1.0, 0), rnd=2
        )
        result = team_defence(team_matches(pd.DataFrame(rows))).set_index("team")

        assert result.loc["HUL", "clean_sheets"] == 2
        assert result.loc["HUL", "x_clean_sheets"] == pytest.approx(math.exp(-2.2) + math.exp(-1))
        assert result.loc["HUL", "gap"] > 1

    def test_ranks_run_from_best_to_worst(self):
        rows = match_rows(1, ("HUL", 0.4, 0), ("ARS", 2.2, 1)) + match_rows(
            2, ("MCI", 1.0, 1), ("LIV", 1.0, 1)
        )
        result = team_defence(team_matches(pd.DataFrame(rows))).set_index("team")

        # Arsenal faced 0.4 xG: the fewest chances conceded, so first.
        assert result.loc["ARS", "rank_xgc"] == 1
        assert result.loc["HUL", "rank_xgc"] == 4
        # Hull kept the only clean sheet.
        assert result.loc["HUL", "rank_clean_sheets"] == 1
        # Three teams tied on none share the next rank.
        assert set(result.drop("HUL")["rank_clean_sheets"]) == {2}


def test_last_rounds_counts_back_from_the_latest():
    rows = pd.DataFrame({"round": [1, 2, 3, 4, 5, 5]})
    assert sorted(last_rounds(rows, 2)["round"]) == [4, 5, 5]
