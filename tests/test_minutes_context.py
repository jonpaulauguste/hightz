"""Experiment 11's context features: every one known before kick-off."""

import pandas as pd
import pytest

from src.features.minutes_context import add_context_features, upcoming_context


def archive():
    """Two clubs, three rounds, one player each side; ARS a week apart, then 3 days."""
    rows = []
    kickoffs = ["2025-08-16T14:00:00Z", "2025-08-23T14:00:00Z", "2025-08-26T19:00:00Z"]
    results = [(2.0, 2, 0.5, 0), (1.0, 1, 1.5, 2), (0.2, 0, 3.0, 4)]  # ARS xg/goals, LEE xg/goals
    matches = zip(kickoffs, results, strict=True)
    for rnd, (kickoff, (a_xg, a_g, l_xg, l_g)) in enumerate(matches, start=1):
        for player, team, home, xg, goals, minutes in [
            (1, "Arsenal", rnd % 2 == 1, a_xg, a_g, [90, 90, 10][rnd - 1]),
            (2, "Leeds", rnd % 2 == 0, l_xg, l_g, [0, 90, 90][rnd - 1]),
        ]:
            rows.append(
                {
                    "season": "2025-26", "fixture": rnd, "round": rnd, "player_id": player,
                    "team": team, "was_home": home, "kickoff_time": kickoff,
                    "expected_goals": xg, "goals_scored": goals, "minutes": minutes,
                    "starts": int(minutes >= 60), "value": 100 + rnd,
                }
            )  # fmt: skip
    return pd.DataFrame(rows)


def by(frame, player, rnd):
    return frame.set_index(["player_id", "round"]).loc[(player, rnd)]


def test_team_form_uses_only_earlier_matches():
    out = add_context_features(archive())
    assert pd.isna(by(out, 1, 1)["team_xg_last"])
    assert by(out, 1, 2)["team_xg_last"] == pytest.approx(2.0)
    assert by(out, 1, 3)["team_xg_last"] == pytest.approx(1.5)


def test_opponent_form_is_the_other_side_of_the_fixture():
    out = add_context_features(archive())
    assert by(out, 1, 3)["opp_xg_last"] == pytest.approx(1.0)  # Leeds: 0.5, 1.5
    assert by(out, 2, 3)["opp_xg_last"] == pytest.approx(1.5)  # Arsenal: 2.0, 1.0


def test_rest_days_count_from_the_club_s_previous_match():
    out = add_context_features(archive())
    assert pd.isna(by(out, 1, 1)["rest_days"])
    assert by(out, 1, 2)["rest_days"] == pytest.approx(7.0)
    assert by(out, 1, 3)["rest_days"] == pytest.approx(3.208, abs=1e-3)


def test_reliability_and_streak_look_back_only():
    out = add_context_features(archive())
    assert pd.isna(by(out, 1, 1)["start_streak"])
    assert by(out, 1, 3)["start_streak"] == 2
    assert by(out, 1, 3)["minutes_share_last10"] == pytest.approx(1.0)
    assert by(out, 2, 2)["start_streak"] == 0


def test_changing_a_later_match_leaves_earlier_rows_alone():
    before = add_context_features(archive())
    changed = archive()
    later = changed["round"] == 3
    changed.loc[later, ["expected_goals", "minutes", "starts"]] = [9.0, 0, 0]
    after = add_context_features(changed)
    columns = ["team_xg_last", "opp_xg_last", "rest_days", "start_streak", "minutes_share_last10"]
    early = before["round"] < 3
    pd.testing.assert_frame_equal(
        before.loc[early, columns].reset_index(drop=True),
        after.loc[after["round"] < 3, columns].reset_index(drop=True),
    )


def test_price_is_in_millions():
    out = add_context_features(archive())
    assert by(out, 1, 2)["price"] == pytest.approx(10.2)


def test_upcoming_context_uses_every_match_so_far():
    played = archive().rename(columns={"fixture": "fixture_id"}).drop(columns=["season"])
    played["team_h"] = played["round"].map({1: 1, 2: 2, 3: 1})  # 1 Arsenal, 2 Leeds
    played["team_a"] = played["round"].map({1: 2, 2: 1, 3: 2})
    upcoming = pd.DataFrame(
        {"team_id": [1, 2], "opponent": [2, 1], "kickoff_time": ["2025-08-30T14:00:00Z"] * 2}
    )
    out = upcoming_context(played, upcoming)
    assert out.loc[1, "team_xg_last"] == pytest.approx((2.0 + 1.0 + 0.2) / 3)
    assert out.loc[1, "opp_xg_last"] == pytest.approx((0.5 + 1.5 + 3.0) / 3)
    assert out.loc[2, "opp_xg_last"] == out.loc[1, "team_xg_last"]
    assert out.loc[1, "rest_days"] == pytest.approx(3.792, abs=1e-3)
