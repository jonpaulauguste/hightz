"""Tests for the price-change nights table and its walk-forward evaluation."""

import numpy as np
import pandas as pd

from src.features.price_nights import nights, player_timeline
from src.models.price import RISE, evaluate, threshold


def sample(time: str, rows: list[tuple]) -> pd.DataFrame:
    """One snapshot; each row is (id, cost, transfers in, transfers out, ownership %)."""
    frame = pd.DataFrame(
        rows,
        columns=[
            "id",
            "now_cost",
            "transfers_in_event",
            "transfers_out_event",
            "selected_by_percent",
        ],
    )
    frame.insert(0, "captured_at", pd.Timestamp(time, tz="UTC"))
    frame["cost_change_event"] = 0
    frame["status"] = "a"
    frame["chance_of_playing_next_round"] = np.nan
    return frame


def test_net_transfers_run_through_a_gameweek_reset_and_restart_at_a_price_change():
    snapshots = pd.concat(
        [
            sample("2026-09-01 18:00", [(1, 50, 100, 10, 5.0)]),
            sample("2026-09-01 21:00", [(1, 50, 300, 20, 5.0)]),  # +190
            # The deadline passed: the counters restarted.
            sample("2026-09-02 00:15", [(1, 50, 40, 0, 5.0)]),  # +40
            sample("2026-09-02 03:00", [(1, 51, 90, 0, 5.0)]),  # +50, and the price rose
            sample("2026-09-02 06:00", [(1, 51, 120, 5, 5.0)]),  # +25 since the rise
        ]
    )
    timeline = player_timeline(snapshots)
    assert timeline["net_step"].tolist() == [0, 190, 40, 50, 25]
    assert timeline["net_since_change"].tolist() == [0, 190, 230, 0, 25]
    assert timeline["last_change"].tolist() == [0, 0, 0, 1, 1]


def test_a_night_is_the_pair_of_samples_around_midnight():
    snapshots = pd.concat(
        [
            sample("2026-09-01 18:00", [(1, 50, 0, 0, 5.0), (2, 60, 0, 0, 1.0)]),
            sample("2026-09-01 21:00", [(1, 50, 500, 0, 5.0), (2, 60, 0, 300, 1.0)]),
            sample("2026-09-02 00:15", [(1, 51, 520, 0, 5.0), (2, 59, 0, 310, 1.0)]),
            sample("2026-09-02 03:00", [(1, 51, 530, 0, 5.0), (2, 59, 0, 320, 1.0)]),
        ]
    )
    table = nights(snapshots).set_index("id")
    assert len(table) == 2  # one night, two players; 00:15 -> 03:00 is not a night
    assert table.loc[1, "target"] == 1
    assert table.loc[2, "target"] == -1
    assert table.loc[1, "net_since_change"] == 500


def synthetic_table(nights_count: int = 30, players: int = 60, seed: int = 0) -> pd.DataFrame:
    """Players rise when net transfers pass 20% of owners, fall below -20%."""
    rng = np.random.default_rng(seed)
    rows = []
    for night in range(nights_count):
        share = rng.normal(0, 0.15, players)
        rows.append(
            pd.DataFrame(
                {
                    "night": pd.Timestamp("2026-09-01") + pd.Timedelta(days=night),
                    "net_share": share,
                    "net_since_change": share * 1e5,
                    "net_24h": share * 3e4,
                    "net_24h_share": share / 3,
                    "selected_by_percent": 5.0,
                    "hours_since_change": 24.0,
                    "last_change": 0,
                    "flagged": 0,
                    "chance": 100,
                    "price": 6.0,
                    "changes_this_gw": 0,
                    "net_24h_vs_market": share / 10,
                    "net_vs_market": share,
                    "hours_to_deadline": 72.0,
                    "hours_since_deadline": 96.0,
                    "target": np.where(share > 0.2, 1, np.where(share < -0.2, -1, 0)),
                }
            )
        )
    return pd.concat(rows, ignore_index=True)


def test_threshold_finds_the_rule_behind_the_moves():
    assert 0.15 <= threshold(synthetic_table(), RISE) <= 0.25


def test_the_model_learns_a_clean_rule_walk_forward():
    result = evaluate(synthetic_table(), min_train=20, top=5)
    assert result.nights == 10
    rises = result.counts("model", RISE)
    assert rises.precision > 0.8
    assert rises.recall > 0.8
    assert result.brier[RISE] < result.brier_base[RISE]


def test_forecast_names_tonights_likely_risers_with_measured_odds():
    from src.models.price import forecast

    history = synthetic_table(nights_count=30)
    history["captured_at"] = history["night"]
    tonight = history[history["night"] == history["night"].max()].copy()
    tonight["id"] = range(len(tonight))
    players = pd.DataFrame(
        {
            "id": tonight["id"],
            "web_name": [f"P{i}" for i in tonight["id"]],
            "team": "AAA",
            "position": "MID",
            "price": 6.0,
        }
    )
    result = forecast(history, tonight, players, top=5)
    assert result["nights_tested"] == 9
    rises = result["rise"]
    assert rises["players"], "a night with clear risers names some"
    likeliest = rises["players"][0]
    assert tonight.set_index("id").loc[likeliest["id"], "net_share"] > 0.2
    assert likeliest["observed"] is not None
    assert {"from", "to", "called", "observed"} <= set(rises["bands"][0])


def test_forecast_waits_for_enough_nights():
    from src.models.price import forecast

    history = synthetic_table(nights_count=10)
    assert forecast(history, history.head(5), pd.DataFrame()) == {}
