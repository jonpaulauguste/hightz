"""When a rebuild is due because a deadline has passed."""

from datetime import UTC, datetime

import pytest
import requests

from scripts import deadline_due

BEFORE = datetime(2026, 12, 26, 10, 59, tzinfo=UTC)
AFTER = datetime(2026, 12, 26, 11, 1, tzinfo=UTC)


def gameweeks(next_id: int | None) -> list[dict]:
    return [
        {"id": 17, "deadline_time": "2026-12-26T11:00:00Z", "is_next": int(next_id == 17)},
        {"id": 18, "deadline_time": "2026-12-29T18:00:00Z", "is_next": int(next_id == 18)},
    ]


def test_fpl_is_not_asked_before_the_deadline():
    def ask():
        raise AssertionError("asked FPL too early")

    assert not deadline_due.is_due(gameweeks(17), ask, BEFORE)


def test_due_once_fpl_has_moved_on():
    assert deadline_due.is_due(gameweeks(17), lambda: gameweeks(18), AFTER)


def test_not_due_while_fpl_still_names_the_old_gameweek():
    assert not deadline_due.is_due(gameweeks(17), lambda: gameweeks(17), AFTER)


@pytest.mark.parametrize("error", [requests.ConnectionError("updating"), requests.HTTPError("503")])
def test_not_due_while_fpl_is_down_for_its_update(error):
    def ask():
        raise error

    assert not deadline_due.is_due(gameweeks(17), ask, AFTER)


def test_an_answer_with_no_gameweeks_is_not_the_end_of_the_season():
    assert not deadline_due.is_due(gameweeks(17), lambda: [], AFTER)


def test_the_last_deadline_is_due_once_then_never_again():
    assert deadline_due.is_due(
        gameweeks(18), lambda: gameweeks(None), datetime(2027, 1, 1, tzinfo=UTC)
    )
    assert not deadline_due.is_due(gameweeks(None), lambda: gameweeks(None), AFTER)
