"""Tests for the scout's expected-points model.

Two of these exist because of bugs the backtest surfaced rather than
hypotheticals. `test_playing_time_counts_each_club_s_own_matches` is the one
that turned a shortlist of eleven Arsenal players back into a shortlist, and
`test_a_player_who_has_not_played_still_gets_rated` is why anyone outside the
two clubs who kicked off first appears at all.
"""

import numpy as np
import pandas as pd
import pytest

from src.features.scout import player_rates, playing_time
from src.models.scout import (
    CLEAN_SHEET_POINTS,
    GOAL_POINTS,
    Context,
    expected_points,
    poisson_at_least,
    poisson_zero,
    shrink,
)

CONTEXT = Context(mean_team_xg=1.4, mean_team_xgc=1.4)


def fixture_row(**overrides) -> pd.DataFrame:
    base = {
        "position": "MID",
        "p60": 0.9,
        "p_play": 0.95,
        "xg90": 0.4,
        "xa90": 0.3,
        "dc90": 2.0,
        "saves90": 0.0,
        "bonus_rate": 0.3,
        "team_xg": 1.4,
        "team_xgc": 1.4,
        "opponent_xg": 1.4,
        "opponent_xgc": 1.4,
        "is_home": 1,
    }
    return pd.DataFrame([{**base, **overrides}])


def played_rows(player: int, team: str, minutes: list[int]) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "player_key": player,
            "team": team,
            "position": "MID",
            "round": range(1, len(minutes) + 1),
            "fixture": range(1, len(minutes) + 1),
            "minutes": minutes,
            "expected_goals": [0.3] * len(minutes),
            "expected_assists": [0.2] * len(minutes),
            "defensive_contribution": [3] * len(minutes),
            "saves": [0] * len(minutes),
            "bonus": [1] * len(minutes),
        }
    )


class TestScoringRules:
    """The scoring rules, which are facts about the game rather than estimates."""

    def test_a_defender_earns_more_for_a_goal_than_a_forward(self):
        """Six points against four is a rule, not something to be learned."""
        defender = expected_points(fixture_row(position="DEF"), CONTEXT)
        forward = expected_points(fixture_row(position="FWD"), CONTEXT)

        assert defender["xp_goals"].iloc[0] > forward["xp_goals"].iloc[0]
        assert GOAL_POINTS["DEF"] > GOAL_POINTS["FWD"]

    def test_a_forward_gets_nothing_for_a_clean_sheet(self):
        assert CLEAN_SHEET_POINTS["FWD"] == 0
        assert expected_points(fixture_row(position="FWD"), CONTEXT)["xp_clean_sheet"].iloc[0] == 0

    def test_a_leaky_opponent_is_worth_more_than_a_mean_one(self):
        weak = expected_points(fixture_row(opponent_xgc=2.2), CONTEXT)
        strong = expected_points(fixture_row(opponent_xgc=0.7), CONTEXT)

        assert weak["xp_goals"].iloc[0] > strong["xp_goals"].iloc[0]

    def test_facing_a_dangerous_attack_costs_a_defender(self):
        easy = expected_points(fixture_row(position="DEF", opponent_xg=0.7), CONTEXT)
        hard = expected_points(fixture_row(position="DEF", opponent_xg=2.5), CONTEXT)

        assert easy["xp_clean_sheet"].iloc[0] > hard["xp_clean_sheet"].iloc[0]
        assert easy["xp_conceded"].iloc[0] > hard["xp_conceded"].iloc[0]

    def test_home_is_worth_more_than_away(self):
        home = expected_points(fixture_row(is_home=1), CONTEXT)
        away = expected_points(fixture_row(is_home=0), CONTEXT)

        assert home["xp"].iloc[0] > away["xp"].iloc[0]

    def test_a_player_who_never_starts_scores_almost_nothing(self):
        benched = expected_points(fixture_row(p60=0.02, p_play=0.05), CONTEXT)

        assert benched["xp"].iloc[0] < 0.5

    def test_only_keepers_are_paid_for_saves(self):
        keeper = expected_points(fixture_row(position="GKP", saves90=3.0), CONTEXT)
        midfielder = expected_points(fixture_row(position="MID", saves90=3.0), CONTEXT)

        assert keeper["xp_saves"].iloc[0] > 0
        assert midfielder["xp_saves"].iloc[0] == 0

    def test_the_total_is_the_sum_of_its_parts(self):
        row = expected_points(fixture_row(position="DEF"), CONTEXT).iloc[0]
        sources = [
            "xp_appearance",
            "xp_goals",
            "xp_assists",
            "xp_clean_sheet",
            "xp_conceded",
            "xp_saves",
            "xp_defensive",
            "xp_bonus",
        ]

        assert row["xp"] == pytest.approx(sum(row[s] for s in sources))

    def test_an_empty_frame_projects_nothing(self):
        assert expected_points(pd.DataFrame(), CONTEXT).empty


class TestProbability:
    """Turning expected goals and actions into the probabilities FPL pays for."""

    def test_a_clean_sheet_is_less_likely_against_a_better_attack(self):
        assert poisson_zero([0.5])[0] > poisson_zero([2.0])[0]

    def test_conceding_nothing_when_nothing_is_expected_is_certain(self):
        assert poisson_zero([0.0])[0] == pytest.approx(1.0)

    def test_defensive_bonus_is_a_threshold_not_a_rate(self):
        """Ten actions scores nothing; the value is the chance of clearing it."""
        below = poisson_at_least(np.array([4.0]), 10)[0]
        above = poisson_at_least(np.array([14.0]), 10)[0]

        assert below < 0.1
        assert above > 0.8

    def test_probabilities_stay_between_zero_and_one(self):
        rates = np.array([0.0, 0.5, 5.0, 50.0])
        values = poisson_at_least(rates, 12)

        assert values.min() >= 0
        assert values.max() <= 1


class TestShrinkage:
    """How much of a player's own record to believe, given how little of it there is."""

    def test_no_minutes_means_the_prior_is_the_answer(self):
        result = shrink(pd.Series([5.0]), pd.Series([0]), pd.Series([0.2]))

        assert result.iloc[0] == pytest.approx(0.2)

    def test_a_full_season_means_the_player_is_the_answer(self):
        result = shrink(pd.Series([0.8]), pd.Series([3000]), pd.Series([0.2]))

        assert result.iloc[0] > 0.65

    def test_the_threshold_is_where_they_carry_equal_weight(self):
        result = shrink(pd.Series([1.0]), pd.Series([500]), pd.Series([0.0]), threshold=500)

        assert result.iloc[0] == pytest.approx(0.5)

    def test_a_missing_observation_falls_back_rather_than_going_null(self):
        result = shrink(pd.Series([np.nan]), pd.Series([900]), pd.Series([0.4]))

        assert result.iloc[0] == pytest.approx(0.4)


class TestPlayingTime:
    """Whether a player will actually be on the pitch."""

    def test_playing_time_counts_each_clubs_own_matches(self):
        """The bug that made the whole shortlist one team.

        In gameweek two one club has played and nineteen have not. Dividing
        every player by the same number of matches said that everyone at those
        nineteen clubs had a two per cent chance of starting, so the only
        players the scout would recommend were the eleven who happened to kick
        off on the Friday.
        """
        played = played_rows(1, "Arsenal", [90])
        roster = pd.DataFrame(
            [
                {"player_key": 1, "position": "MID", "team": "Arsenal"},
                {"player_key": 2, "position": "MID", "team": "Liverpool"},
            ]
        )
        prior = pd.DataFrame(
            [
                {"player_key": 1, "minutes": 3000},
                {"player_key": 2, "minutes": 3000},
            ]
        )

        rates = player_rates(played, prior=prior, roster=roster)
        result = playing_time(rates, pd.Series({"Arsenal": 1})).set_index("player_key")

        # Liverpool have not kicked off, so their starter keeps last season's
        # standing rather than being written off.
        assert result.loc[2, "p60"] > 0.5

    def test_sitting_out_counts_as_evidence(self):
        """The bug that kept a benched keeper on the shortlist for five weeks.

        Playing time was shrunk by the minutes a player had *played*, so a
        player who never plays never accumulates evidence and keeps last
        season's standing forever. The sample for a starting probability is
        the matches his club has played — the opportunities, not the successes.
        """
        played = played_rows(1, "Spurs", [90, 90, 90, 90])
        roster = pd.DataFrame(
            [
                {"player_key": 1, "position": "GKP", "team": "Spurs"},
                {"player_key": 2, "position": "GKP", "team": "Spurs"},
            ]
        )
        # Both were ever-presents last season, at different clubs.
        prior = pd.DataFrame(
            [{"player_key": 1, "minutes": 3420}, {"player_key": 2, "minutes": 3420}]
        )

        rates = player_rates(played, prior=prior, roster=roster)
        result = playing_time(rates, pd.Series({"Spurs": 4})).set_index("player_key")

        assert result.loc[1, "p60"] > 0.9
        # Four missed matches outweigh a season-old prior. How far they move
        # it is the tuned threshold's business; that they move it is not.
        assert result.loc[2, "p60"] < 0.5

    def test_a_player_who_has_not_played_still_gets_rated(self):
        roster = pd.DataFrame([{"player_key": 9, "position": "FWD", "team": "Leeds"}])
        rates = player_rates(pd.DataFrame(), prior=None, roster=roster)

        assert len(rates) == 1
        assert rates["minutes"].iloc[0] == 0

    def test_a_regular_starter_rates_above_a_bench_player(self):
        played = pd.concat(
            [played_rows(1, "Arsenal", [90, 90, 90]), played_rows(2, "Arsenal", [5, 0, 8])]
        )
        rates = player_rates(played)
        result = playing_time(rates, pd.Series({"Arsenal": 3})).set_index("player_key")

        assert result.loc[1, "p60"] > result.loc[2, "p60"]

    def test_probabilities_stay_in_range(self):
        played = played_rows(1, "Arsenal", [90] * 30)
        result = playing_time(player_rates(played), pd.Series({"Arsenal": 30}))

        assert 0 <= result["p60"].iloc[0] <= 1
        assert result["p_play"].iloc[0] >= result["p60"].iloc[0]
