"""A club's recent record: the result from the fixture, the chances from xG."""

import pandas as pd
import pytest

from src.features.team_form import match_rows, summarise


def fixtures():
    return pd.DataFrame(
        [
            # Arsenal 2-0 Leeds at home; Leeds 1-1 Arsenal a week later.
            {"fixture": 1, "kickoff_time": "2026-08-22T11:30:00Z",
             "home": "Arsenal", "away": "Leeds", "home_short": "ARS", "away_short": "LEE",
             "home_score": 2, "away_score": 0},
            {"fixture": 2, "kickoff_time": "2026-08-29T14:00:00Z",
             "home": "Leeds", "away": "Arsenal", "home_short": "LEE", "away_short": "ARS",
             "home_score": 1, "away_score": 1},
        ]
    )  # fmt: skip


def totals():
    return pd.DataFrame(
        [
            {"fixture": 1, "team": "Arsenal", "round": 1, "xg": 2.4, "xgc": 0.3},
            {"fixture": 1, "team": "Leeds", "round": 1, "xg": 0.3, "xgc": 2.4},
            {"fixture": 2, "team": "Leeds", "round": 2, "xg": 0.9, "xgc": 1.6},
            {"fixture": 2, "team": "Arsenal", "round": 2, "xg": 1.6, "xgc": 0.9},
        ]
    )


class TestMatchRows:
    """Each team's side of each match."""

    def test_the_score_is_read_from_the_right_side_of_the_fixture(self):
        rows = match_rows(totals(), fixtures()).set_index(["team", "fixture"])

        assert rows.loc[("Arsenal", 1), "goals"] == 2
        assert rows.loc[("Arsenal", 1), "conceded"] == 0
        assert not rows.loc[("Arsenal", 2), "is_home"]
        assert rows.loc[("Arsenal", 2), "opponent"] == "LEE"
        assert rows.loc[("Leeds", 2), "goals"] == 1

    def test_rows_run_oldest_first(self):
        rows = match_rows(totals(), fixtures())
        assert rows["fixture"].tolist() == [1, 1, 2, 2]


class TestSummarise:
    """Recent matches, averages and ranks."""

    def test_averages_are_per_match_and_ranks_favour_the_better_side(self):
        summary = summarise(match_rows(totals(), fixtures()))
        arsenal, leeds = summary["Arsenal"], summary["Leeds"]

        assert arsenal["season"]["xg"] == pytest.approx(2.0)
        assert arsenal["season"]["cleanSheets"] == 1
        assert arsenal["season"]["rankXg"] == 1
        assert arsenal["season"]["rankXgc"] == 1  # conceded the fewest chances
        assert leeds["season"]["rankXgc"] == 2

    def test_the_window_is_the_last_n_matches(self):
        summary = summarise(match_rows(totals(), fixtures()), recent=1)
        assert [m["round"] for m in summary["Arsenal"]["recent"]] == [2]
        assert summary["Arsenal"]["window"]["xg"] == pytest.approx(1.6)

    def test_nothing_played_is_an_empty_summary(self):
        empty = match_rows(totals().iloc[0:0], fixtures())
        assert summarise(empty) == {}
