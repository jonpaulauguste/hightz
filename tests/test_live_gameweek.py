"""While a gameweek is being played, every projection looks past it.

FPL leaves a gameweek unfinished for up to a few days after its deadline. The
Scout, captaincy and minutes model used to start from it, so the site showed
last week's captain under next week's countdown.
"""

import pytest

from src.features.scout import upcoming_fixtures
from src.models.minutes_live import next_fixtures


@pytest.fixture
def schedule(db):
    """Two clubs meeting in GW1 and again, reversed, in GW2."""
    db.executemany(
        "INSERT INTO teams (id, name, short_name) VALUES (?, ?, ?)",
        [(1, "Arsenal", "ARS"), (2, "Man City", "MCI")],
    )
    db.executemany(
        "INSERT INTO gameweeks (id, name, finished, is_current, is_next) VALUES (?, ?, 0, 0, 0)",
        [(1, "Gameweek 1"), (2, "Gameweek 2")],
    )
    db.executemany(
        """
        INSERT INTO fixtures
            (id, event, kickoff_time, team_h, team_a,
             team_h_difficulty, team_a_difficulty, finished)
        VALUES (?, ?, ?, ?, ?, 3, 3, 0)
        """,
        [(10, 1, "2026-08-22T14:00:00Z", 1, 2), (20, 2, "2026-08-29T14:00:00Z", 2, 1)],
    )
    return db


def test_a_live_gameweek_is_skipped(schedule):
    schedule.execute("UPDATE gameweeks SET is_current = 1 WHERE id = 1")
    schedule.execute("UPDATE gameweeks SET is_next = 1 WHERE id = 2")

    assert set(upcoming_fixtures(schedule, 1)["round"]) == {2}
    assert set(next_fixtures(schedule)["event"]) == {2}


def test_the_next_gameweek_is_included_before_its_deadline(schedule):
    schedule.execute("UPDATE gameweeks SET is_next = 1 WHERE id = 1")

    assert set(upcoming_fixtures(schedule, 1)["round"]) == {1}
    assert set(next_fixtures(schedule)["event"]) == {1}


def test_with_no_next_deadline_unfinished_matches_still_count(schedule):
    assert set(upcoming_fixtures(schedule, 5)["round"]) == {1, 2}
