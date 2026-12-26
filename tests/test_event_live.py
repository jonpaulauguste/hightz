"""Tests for loading a gameweek from the live endpoint.

The one that matters is `test_a_fixture_that_has_not_kicked_off_is_not_a_blank`.
The endpoint lists every scheduled match from the moment a gameweek opens, so
without a filter the whole league gets a row of zeros before a ball is kicked —
and a rolling form feature cannot tell that apart from a player being dropped.
"""

import pandas as pd

from src.ingestion import database, transform


def fixtures(started: bool = True) -> dict[int, dict]:
    return {
        10: {
            "id": 10,
            "team_h": 1,
            "team_a": 2,
            "kickoff_time": "2026-08-21T19:00:00Z",
            "started": 1 if started else 0,
            "minutes": 90 if started else 0,
        },
        11: {
            "id": 11,
            "team_h": 3,
            "team_a": 1,
            "kickoff_time": "2026-08-23T14:00:00Z",
            "started": 1 if started else 0,
            "minutes": 90 if started else 0,
        },
    }


def element(fixture_ids: list[int], minutes_per_fixture: list[int], **stats) -> dict:
    return {
        "id": 7,
        "team_id": 1,
        "stats": {"minutes": sum(minutes_per_fixture), "total_points": 12, "bps": 40, **stats},
        "explain": [
            {"fixture": f, "stats": [{"identifier": "minutes", "value": m}]}
            for f, m in zip(fixture_ids, minutes_per_fixture, strict=True)
        ],
    }


def columns(db) -> list[str]:
    return database.table_columns(db, "player_gameweeks")


def test_a_fixture_that_has_not_kicked_off_is_not_a_blank(db):
    live = {"elements": [element([10], [0])]}

    frame = transform.event_live_frame(1, live, fixtures(started=False), columns(db))

    assert frame.empty


def test_a_match_still_being_played_is_left_out(db):
    """Half a match would read as a player taken off at half-time."""
    playing = fixtures()
    playing[10]["minutes"] = 45

    frame = transform.event_live_frame(1, {"elements": [element([10], [45])]}, playing, columns(db))

    assert frame.empty


def test_a_finished_match_counts_whatever_its_clock_says(db):
    done = fixtures()
    done[10].update(finished=1, minutes=0)

    frame = transform.event_live_frame(1, {"elements": [element([10], [90])]}, done, columns(db))

    assert len(frame) == 1


def test_a_double_with_one_match_to_come_keeps_the_one_played(db):
    half_done = fixtures()
    half_done[11].update(started=0, minutes=0)

    frame = transform.event_live_frame(
        1, {"elements": [element([10, 11], [90, 0])]}, half_done, columns(db)
    )

    assert frame["fixture_id"].tolist() == [10]
    assert frame["minutes"].tolist() == [90]
    assert frame["bps"].tolist() == [40]


def test_one_row_per_player_per_fixture(db):
    live = {"elements": [element([10], [90])]}

    frame = transform.event_live_frame(1, live, fixtures(), columns(db))

    assert len(frame) == 1
    assert frame.iloc[0]["minutes"] == 90
    assert frame.iloc[0]["round"] == 1


def test_home_and_opponent_come_from_the_fixture(db):
    live = {"elements": [element([10], [90])]}

    row = transform.event_live_frame(1, live, fixtures(), columns(db)).iloc[0]

    assert row["was_home"] == 1
    assert row["opponent_team"] == 2


def test_an_away_fixture_is_recorded_as_away(db):
    live = {"elements": [element([11], [90])]}

    row = transform.event_live_frame(1, live, fixtures(), columns(db)).iloc[0]

    assert row["was_home"] == 0
    assert row["opponent_team"] == 3


def test_a_double_gameweek_splits_totals_by_minutes(db):
    """`stats` covers the whole gameweek; `explain` is per match."""
    live = {"elements": [element([10, 11], [90, 30])]}

    frame = transform.event_live_frame(1, live, fixtures(), columns(db))

    assert len(frame) == 2
    assert frame["minutes"].tolist() == [90, 30]
    # 40 BPS split 90:30 — the totals still add up to what was earned.
    assert frame["bps"].sum() == 40


def test_a_double_where_nobody_played_splits_evenly(db):
    """Two zero-minute rows must not divide by zero or vanish."""
    live = {"elements": [element([10, 11], [0, 0])]}

    frame = transform.event_live_frame(1, live, fixtures(), columns(db))

    assert len(frame) == 2
    assert frame["minutes"].tolist() == [0, 0]


def test_counts_stay_whole_numbers(db):
    """Half a goal is not a thing, even in a double gameweek."""
    live = {"elements": [element([10, 11], [60, 30], goals_scored=1)]}

    frame = transform.event_live_frame(1, live, fixtures(), columns(db))

    assert frame["goals_scored"].sum() == 1
    assert all(float(v).is_integer() for v in frame["goals_scored"])


def test_an_empty_gameweek_returns_the_right_shape(db):
    frame = transform.event_live_frame(1, {"elements": []}, fixtures(), columns(db))

    assert frame.empty
    assert isinstance(frame, pd.DataFrame)
