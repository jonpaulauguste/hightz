"""Price and ownership history: one point a day, the last sample of that day."""

import pandas as pd

from src.features.price_history import daily_history


def sample(when: str, pid: int, cost: int, own: float) -> dict:
    return {
        "captured_at": pd.Timestamp(when, tz="UTC"),
        "id": pid,
        "now_cost": cost,
        "selected_by_percent": own,
    }


def test_each_day_keeps_its_last_sample_in_millions():
    history = daily_history(
        pd.DataFrame(
            [
                sample("2026-09-20 03:00", 1, 150, 70.0),
                sample("2026-09-20 21:00", 1, 151, 71.5),  # the day's close
                sample("2026-09-21 03:00", 1, 151, 72.0),
            ]
        )
    )
    assert history["days"] == ["2026-09-20", "2026-09-21"]
    assert history["players"][1]["price"] == [15.1, 15.1]
    assert history["players"][1]["own"] == [71.5, 72.0]


def test_a_missing_day_is_a_gap_not_an_invented_value():
    history = daily_history(
        pd.DataFrame(
            [
                sample("2026-09-20 21:00", 1, 50, 1.0),
                sample("2026-09-21 21:00", 2, 45, 0.5),  # player 1 not sampled
                sample("2026-09-22 21:00", 1, 51, 1.2),
            ]
        )
    )
    assert history["players"][1]["price"] == [5.0, None, 5.1]


def test_no_snapshots_is_an_empty_history():
    assert daily_history(pd.DataFrame()) == {"days": [], "players": {}}
