"""Tests for the modelling feature builder.

The central test is `test_future_gameweeks_do_not_change_past_features`. Every
other guarantee in this file is a detail; that one is the guarantee. A feature
pipeline that silently reads the future produces a model with an excellent
backtest and no predictive power, and the failure is invisible in the metrics —
which is exactly why it has to be asserted rather than reviewed.
"""

import pandas as pd
import pytest

from src.features.build import (
    ROLLING_WINDOWS,
    add_lagged_features,
    build_history_table,
    build_training_table,
    feature_columns,
    load_history,
)
from src.ingestion import database, transform


def gameweek_rows(player_id: int, points: list[int]) -> pd.DataFrame:
    """A tidy per-gameweek frame for one player, one row per gameweek."""
    return pd.DataFrame(
        {
            "player_id": player_id,
            "round": range(1, len(points) + 1),
            "fixture_id": range(1, len(points) + 1),
            "total_points": points,
            "minutes": [90] * len(points),
            "starts": [1] * len(points),
            "was_home": [i % 2 for i in range(len(points))],
        }
    )


def test_rolling_features_exclude_the_current_gameweek():
    """The row for GW N must summarise GW N-1 and earlier, never N."""
    frame = add_lagged_features(gameweek_rows(1, [2, 4, 6, 8]))

    # GW1 has nothing before it.
    assert pd.isna(frame.loc[frame["round"] == 1, "total_points_last3"].item())

    # GW2 sees only GW1.
    assert frame.loc[frame["round"] == 2, "total_points_last3"].item() == 2.0

    # GW3 sees GW1 and GW2, not its own 6.
    assert frame.loc[frame["round"] == 3, "total_points_last3"].item() == 3.0

    # GW4 sees 2, 4, 6 — mean 4 — and not its own 8.
    assert frame.loc[frame["round"] == 4, "total_points_last3"].item() == 4.0


def test_future_gameweeks_do_not_change_past_features():
    """The guarantee this module exists for.

    Features for gameweeks 1-3 must be identical whether or not gameweeks 4-8
    are present in the input. If they differ, the pipeline is reading forward
    in time and every backtest built on it is meaningless.
    """
    full = add_lagged_features(gameweek_rows(1, [2, 9, 1, 12, 4, 7, 3, 15]))
    truncated = add_lagged_features(gameweek_rows(1, [2, 9, 1]))

    engineered = [c for c in truncated.columns if c.endswith("_last3") or c.startswith("career_")]
    assert engineered, "no engineered columns to compare"

    early_full = full[full["round"] <= 3][engineered].reset_index(drop=True)
    early_truncated = truncated[truncated["round"] <= 3][engineered].reset_index(drop=True)

    pd.testing.assert_frame_equal(early_full, early_truncated)


def test_players_do_not_leak_into_each_other():
    """One player's history must never inform another's features."""
    combined = pd.concat(
        [gameweek_rows(1, [10, 10, 10]), gameweek_rows(2, [0, 0, 0])], ignore_index=True
    )
    frame = add_lagged_features(combined)

    # Player 2's average must reflect only player 2, despite sharing the frame.
    second = frame[(frame["player_id"] == 2) & (frame["round"] == 3)]
    assert second["total_points_last3"].item() == 0.0

    first = frame[(frame["player_id"] == 1) & (frame["round"] == 3)]
    assert first["total_points_last3"].item() == 10.0


def test_rows_are_not_reordered_by_the_builder():
    """Rolling windows depend on order, so a shuffled input must still work."""
    ordered = add_lagged_features(gameweek_rows(1, [1, 2, 3, 4]))
    shuffled = add_lagged_features(gameweek_rows(1, [1, 2, 3, 4]).sample(frac=1, random_state=0))

    columns = ["round", "total_points_last3"]
    pd.testing.assert_frame_equal(
        ordered[columns].reset_index(drop=True),
        shuffled.sort_values("round")[columns].reset_index(drop=True),
    )


@pytest.mark.parametrize("window", ROLLING_WINDOWS)
def test_every_window_is_produced(window):
    frame = add_lagged_features(gameweek_rows(1, [1, 2, 3, 4, 5, 6, 7]))
    assert f"total_points_last{window}" in frame.columns


def test_feature_columns_exclude_the_target_and_outcomes():
    """Model inputs must not contain this gameweek's own results."""
    frame = add_lagged_features(gameweek_rows(1, [1, 2, 3, 4]))
    features = feature_columns(frame)

    assert "total_points" not in features, "the target leaked into the features"
    for outcome in ("minutes", "starts", "goals_scored", "bps"):
        assert outcome not in features, f"{outcome} is this gameweek's outcome"


def test_empty_history_produces_an_empty_table(db):
    """Pre-season the table is empty, which is a state and not a failure."""
    frame = build_training_table(db)
    assert frame.empty


def test_build_runs_against_a_real_schema(db, bootstrap, fixtures, element_summary):
    """End to end against the actual database, not just a hand-made frame."""
    columns = lambda table: database.table_columns(db, table)  # noqa: E731
    database.upsert(db, "teams", transform.teams_frame(bootstrap, columns("teams")))
    database.upsert(db, "gameweeks", transform.gameweeks_frame(bootstrap, columns("gameweeks")))
    database.upsert(db, "players", transform.players_frame(bootstrap, columns("players")))
    database.upsert(db, "fixtures", transform.fixtures_frame(fixtures, columns("fixtures")))

    # Two gameweeks for one player, so there is a history to roll over.
    history = element_summary["history"][0]
    element_summary["history"] = [
        dict(history, fixture=1, round=1, total_points=8),
        dict(history, fixture=2, round=2, total_points=2),
    ]
    database.upsert(
        db,
        "player_gameweeks",
        transform.player_gameweeks_frame(1, element_summary, columns("player_gameweeks")),
    )

    frame = build_training_table(db)

    # GW1 is dropped for having no prior history; GW2 survives and its
    # features describe GW1.
    assert len(frame) == 1
    assert frame["round"].item() == 2
    assert frame["total_points_last3"].item() == 8.0
    assert frame["total_points"].item() == 2.0


# --- Multi-season history --------------------------------------------------


def history_rows(season: str, position: str = "MID", element: int = 1) -> pd.DataFrame:
    """Three gameweeks of archive-shaped history for one player."""
    return pd.DataFrame(
        {
            "season": season,
            "element": element,
            "fixture": [1, 2, 3],
            "round": [1, 2, 3],
            "position": position,
            "minutes": [90, 45, 0],
            "starts": [1, 0, 0],
            "total_points": [6, 2, 0],
            "was_home": [1, 0, 1],
        }
    )


def test_managers_are_not_treated_as_footballers(db):
    """The Assistant Manager chip made managers pickable assets with position AM.

    They have no minutes and no relationship to anything the model predicts, so
    they have to be removed before they become 322 rows of a different game.
    """
    database.upsert(db, "player_gameweek_history", history_rows("2024-25", position="AM"))
    database.upsert(
        db, "player_gameweek_history", history_rows("2024-25", position="MID", element=2)
    )

    frame = load_history(db)

    assert frame["position"].unique().tolist() == ["MID"]


def test_the_same_element_id_in_two_seasons_is_two_players(db):
    """FPL reassigns ids every summer; splicing the careers would be invisible."""
    database.upsert(db, "player_gameweek_history", history_rows("2023-24"))
    database.upsert(db, "player_gameweek_history", history_rows("2024-25"))

    frame = load_history(db)

    assert frame["player_id"].nunique() == 2


def test_period_orders_gameweeks_across_seasons(db):
    """Gameweek 3 of 2023-24 must sort before gameweek 1 of 2024-25."""
    database.upsert(db, "player_gameweek_history", history_rows("2023-24"))
    database.upsert(db, "player_gameweek_history", history_rows("2024-25"))

    frame = load_history(db)
    earlier = frame.loc[frame["season"] == "2023-24", "period"].max()
    later = frame.loc[frame["season"] == "2024-25", "period"].min()

    assert earlier < later


def test_form_never_carries_across_a_season_boundary(db):
    """Last May's minutes are not this August's form — different squad, different player."""
    database.upsert(db, "player_gameweek_history", history_rows("2023-24"))
    database.upsert(db, "player_gameweek_history", history_rows("2024-25"))

    frame = build_history_table(db)
    first_of_new_season = frame[(frame["season"] == "2024-25") & (frame["round"] == 2)]

    # Round 2 is the first row kept (round 1 has no history), and its three-game
    # mean must see only round 1 of its own season.
    assert first_of_new_season["minutes_last3"].iloc[0] == 90


def test_empty_history_returns_empty_without_raising(db):
    assert load_history(db).empty
    assert build_history_table(db).empty
