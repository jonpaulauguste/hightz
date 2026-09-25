"""Tests for the scout's expected-points model.

Two of these exist because of bugs the backtest surfaced rather than
hypotheticals. `test_playing_time_counts_each_club_s_own_matches` is the one
that turned a shortlist of eleven Arsenal players back into a shortlist, and
`test_a_player_who_has_not_played_still_gets_rated` is why anyone outside the
two clubs who kicked off first appears at all.
"""

import math
import sqlite3

import numpy as np
import pandas as pd
import pytest

from src.features.scout import load_current, player_rates, playing_time
from src.ingestion import database
from src.models.scout import (
    CLEAN_SHEET_POINTS,
    GOAL_POINTS,
    SHRINK_PERSONAL,
    SHRINK_POSITIONAL,
    Context,
    defcon_clear_probability,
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

    def test_conceding_one_goal_costs_nothing(self):
        """The penalty is a point per *complete* two goals, so it is floored.

        Charging half a point per expected goal conceded — E[G]/2 instead of
        E[floor(G/2)] — over-penalised every defender by about 7%.
        """
        row = fixture_row(position="DEF", p60=1.0, p_play=1.0)
        frame = expected_points(row, CONTEXT)
        rate = frame["opponent_goals"].iloc[0]
        pmf = [math.exp(-rate) * rate**k / math.factorial(k) for k in range(40)]
        floored = sum((k // 2) * pk for k, pk in enumerate(pmf))

        assert frame["xp_conceded"].iloc[0] == pytest.approx(-floored, rel=1e-6)

    def test_saves_are_paid_per_complete_three(self):
        frame = expected_points(fixture_row(position="GKP", saves90=3.0, p60=1.0), CONTEXT)
        pmf = [math.exp(-3.0) * 3.0**k / math.factorial(k) for k in range(40)]

        assert frame["xp_saves"].iloc[0] == pytest.approx(
            sum((k // 3) * pk for k, pk in enumerate(pmf)), rel=1e-6
        )

    def test_the_defensive_bar_is_cleared_while_playing_not_on_average(self):
        """P(60) times P(clear the bar | plays), not P(clear the bar) at a diluted rate.

        A threshold is not linear, so blending the chance of playing into the
        rate before applying it gives a different — wrong — number.
        """
        frame = expected_points(fixture_row(position="DEF", dc90=11.0, p60=0.5), CONTEXT)
        expected = 0.5 * defcon_clear_probability(np.array([11.0]), "DEF")[0] * 2

        assert frame["xp_defensive"].iloc[0] == pytest.approx(expected, rel=1e-6)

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

    def test_defender_counts_spread_wider_than_poisson(self):
        """Same mean, fatter tails: a busy defender clears the bar less often, a quiet one more."""
        busy, quiet = np.array([12.0]), np.array([6.0])

        assert defcon_clear_probability(busy, "DEF")[0] < poisson_at_least(busy, 10)[0]
        assert defcon_clear_probability(quiet, "DEF")[0] > poisson_at_least(quiet, 10)[0]

    def test_negative_binomial_sums_to_the_right_tail(self):
        """Checked against the closed form, not against itself."""
        gamma = math.gamma
        mean, phi, bar = 9.0, 1.4, 10
        size, p = mean / (phi - 1), 1 / phi
        below = sum(
            gamma(k + size) / (gamma(size) * gamma(k + 1)) * p**size * (1 - p) ** k
            for k in range(bar)
        )
        assert defcon_clear_probability(np.array([mean]), "DEF")[0] == pytest.approx(1 - below)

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

    def test_a_new_signing_is_not_pulled_toward_zero_before_gameweek_six(self):
        """The Silva bug: no previous season, so the positional mean is the prior.

        It was averaged over players with 500+ minutes, which nobody has after
        five gameweeks, so it came out as zero and a defender making eleven
        defensive actions a match was rated at five.
        """
        played = pd.concat(
            [
                played_rows(1, "Bournemouth", [90] * 5),
                played_rows(2, "Bournemouth", [90] * 5),
            ]
        ).assign(position="DEF", defensive_contribution=11)
        prior = pd.DataFrame([{"player_key": 1, "minutes": 3000, "defensive_contribution": 300}])

        rates = player_rates(played, prior=prior).set_index("player_key")

        assert rates.loc[2, "dc90"] > 10
        assert rates.loc[2, "xg90"] > 0.2

    def test_a_players_own_last_season_outweighs_five_matches_longer_than_an_average(self):
        """Two speeds: a personal prior earns more trust than a positional one.

        Same five matches at 11 defensive actions. The one with last season
        on record (6 a match) is pulled further toward it than the newcomer is
        toward the league's average.
        """
        played = pd.concat(
            [
                played_rows(1, "Bournemouth", [90] * 5),
                played_rows(2, "Bournemouth", [90] * 5),
                played_rows(3, "Bournemouth", [90] * 5).assign(defensive_contribution=6),
            ]
        ).assign(position="DEF")
        played.loc[played["player_key"] != 3, "defensive_contribution"] = 11
        prior = pd.DataFrame(
            [{"player_key": 1, "minutes": 3150, "defensive_contribution": 210}]  # 6 per 90
        )

        rates = player_rates(played, prior=prior).set_index("player_key")
        own = 450 / (450 + SHRINK_PERSONAL["dc90"])
        league = 450 / (450 + SHRINK_POSITIONAL["dc90"])
        league_mean = (11 + 11 + 6) / 3

        assert rates.loc[1, "dc90"] == pytest.approx(own * 11 + (1 - own) * 6)
        assert rates.loc[2, "dc90"] == pytest.approx(league * 11 + (1 - league) * league_mean)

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


class TestLoadCurrent:
    """Which club a match row belongs to."""

    def test_a_summer_signing_s_old_matches_stay_with_his_old_club(self):
        """The bug that halved Haaland's chance of starting.

        Rows were labelled with the club a player is at *now*. Semenyo's
        Bournemouth matches were filed as Man City's, so City appeared to have
        played nine matches in five gameweeks and every regular starter there
        looked like he had missed four of them.
        """
        conn = sqlite3.connect(":memory:")
        database.create_schema(conn)
        conn.executemany(
            "INSERT INTO teams (id, code, name, short_name) VALUES (?, ?, ?, ?)",
            [(1, 91, "Bournemouth", "BOU"), (2, 43, "Man City", "MCI"), (3, 1, "Leeds", "LEE")],
        )
        # He plays for Man City now...
        conn.execute(
            "INSERT INTO players (id, code, web_name, team_id, position, snapshot_at) "
            "VALUES (7, 7, 'Semenyo', 2, 'MID', '2026-09-24T00:00:00Z')"
        )
        # ...but this match was Bournemouth at home to Leeds.
        conn.execute(
            "INSERT INTO fixtures (id, event, team_h, team_a, finished) VALUES (1, 1, 1, 3, 1)"
        )
        conn.execute(
            "INSERT INTO player_gameweeks (player_id, fixture_id, round, was_home, minutes) "
            "VALUES (7, 1, 1, 1, 90)"
        )

        rows = load_current(conn)

        assert rows["team"].tolist() == ["Bournemouth"]
