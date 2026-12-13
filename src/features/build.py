"""Build the modelling table from per-gameweek history.

The whole file exists to enforce one rule: **a row describing gameweek N may
only contain information that was knowable before gameweek N kicked off.**

That is easy to state and easy to violate. A rolling mean computed with pandas'
default settings includes the current row. A season total joined from the
players table includes every gameweek, including future ones. Both produce a
model that scores beautifully in backtest and is worthless in use, because at
prediction time the features it wants do not exist yet.

Every feature here is therefore built from `shift(1)` within a player, so the
current gameweek is excluded by construction rather than by care. The property
is tested directly in tests/test_features.py: features for a given gameweek
must be byte-identical whether or not later gameweeks are present in the input.
"""

from __future__ import annotations

import logging
import sqlite3

import pandas as pd

from src.features.minutes_context import CONTEXT_GROUPS, add_context_features

logger = logging.getLogger(__name__)

# Windows for rolling form, in gameweeks. Three is "current form" as most
# managers use the word; six is closer to a settled rate.
ROLLING_WINDOWS = (3, 6)

# Per-gameweek columns worth averaging over recent history. These are the
# player's own outputs — the things that carry from week to week.
ROLLING_COLUMNS = [
    "total_points",
    "minutes",
    "goals_scored",
    "assists",
    "bps",
    "influence",
    "creativity",
    "threat",
    "expected_goals",
    "expected_assists",
    "expected_goal_involvements",
    "defensive_contribution",
]

# What the model predicts.
TARGET = "total_points"

# The four positions that describe a footballer. Anything else in the data is
# not one — see load_history().
PLAYER_POSITIONS = ("GKP", "DEF", "MID", "FWD")


def load_gameweeks(conn: sqlite3.Connection) -> pd.DataFrame:
    """Read per-gameweek history joined to player and fixture context.

    Args:
        conn: Open connection to fpl.db.

    Returns:
        One row per player per match, ordered by player then gameweek. Empty
        with the right columns if no gameweeks have been played.
    """
    frame = pd.read_sql(
        """
        SELECT pgw.*,
               p.position, p.team_id,
               t.short_name AS team,
               f.team_h, f.team_a, f.team_h_difficulty, f.team_a_difficulty
        FROM player_gameweeks pgw
        JOIN players p ON p.id = pgw.player_id
        LEFT JOIN teams t ON t.id = p.team_id
        LEFT JOIN fixtures f ON f.id = pgw.fixture_id
        ORDER BY pgw.player_id, pgw.round
        """,
        conn,
    )

    if frame.empty:
        logger.warning("player_gameweeks is empty — no gameweeks played yet")

    return frame


def add_lagged_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Add rolling form features, every one of them strictly backward-looking.

    For each player, each rolling window is computed on values *shifted by one
    gameweek*, so the row for gameweek N summarises gameweeks N-1 and earlier
    and never N itself.

    Args:
        frame: Output of load_gameweeks(), ordered by player and round.

    Returns:
        The frame with added `<column>_last<N>` columns, plus `career_<column>`
        expanding means and `games_played`.
    """
    if frame.empty:
        return frame

    frame = frame.sort_values(["player_id", "round"]).copy()
    grouped = frame.groupby("player_id", sort=False)

    for column in ROLLING_COLUMNS:
        if column not in frame.columns:
            continue

        # shift(1) first, then roll. Rolling then shifting would still include
        # the current row inside the window before moving the result, which is
        # the subtle version of this bug.
        previous = grouped[column].shift(1)

        for window in ROLLING_WINDOWS:
            frame[f"{column}_last{window}"] = previous.groupby(frame["player_id"]).transform(
                lambda s, w=window: s.rolling(w, min_periods=1).mean()
            )

        # Expanding mean over everything before this gameweek.
        frame[f"career_{column}"] = previous.groupby(frame["player_id"]).transform(
            lambda s: s.expanding().mean()
        )

    # How much history the row actually has. A three-game average built from
    # one game is far less reliable than one built from three, and the model
    # should be able to see that.
    frame["games_played"] = grouped.cumcount()

    return frame


def add_availability_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Add features describing whether the player is likely to play at all.

    The EDA finding this exists for: season-over-season correlation drops from
    0.59 to 0.37 once you restrict to regular starters, meaning most apparent
    predictability in FPL is simply *did they play*. Minutes deserve to be
    modelled explicitly rather than left implicit in a points average.

    Args:
        frame: Frame with lagged minutes columns already added.

    Returns:
        The frame with `minutes_last`, `started_last3`, `minutes_share_last3`
        and `is_home`.
    """
    if frame.empty:
        return frame

    grouped = frame.groupby("player_id", sort=False)

    if "minutes" in frame.columns:
        # Last week alone, not averaged. A player dropped for one game and a
        # player easing back from injury have the same three-game mean and very
        # different next weeks; only the most recent match separates them.
        frame["minutes_last"] = grouped["minutes"].shift(1)

    if "starts" in frame.columns:
        previous_starts = grouped["starts"].shift(1)
        frame["started_last3"] = previous_starts.groupby(frame["player_id"]).transform(
            lambda s: s.rolling(3, min_periods=1).mean()
        )

    if "minutes_last3" in frame.columns:
        # Share of a full match, so the scale is interpretable: 1.0 means they
        # played every minute of the last three.
        frame["minutes_share_last3"] = (frame["minutes_last3"] / 90).clip(0, 1)

    if "was_home" in frame.columns:
        frame["is_home"] = frame["was_home"].astype(int)

    return frame


def add_fixture_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Add the difficulty of the fixture being predicted.

    Fixture difficulty is one of the few things that is legitimately known
    *before* a gameweek, so unlike everything else here it is used unshifted.

    Args:
        frame: Frame with team and fixture columns.

    Returns:
        The frame with an `opponent_difficulty` column.
    """
    if frame.empty:
        return frame

    if {"was_home", "team_h_difficulty", "team_a_difficulty"} <= set(frame.columns):
        frame["opponent_difficulty"] = frame["team_h_difficulty"].where(
            frame["was_home"].astype(bool), frame["team_a_difficulty"]
        )

    return frame


def build_training_table(conn: sqlite3.Connection) -> pd.DataFrame:
    """Build the full modelling table.

    Args:
        conn: Open connection to fpl.db.

    Returns:
        One row per player-gameweek with backward-looking features and the
        target. Rows with no prior history are dropped: a model cannot learn
        from a row whose every feature is null, and keeping them would let the
        imputer invent a past that never happened.
    """
    frame = load_gameweeks(conn)
    if frame.empty:
        return frame

    frame = add_lagged_features(frame)
    frame = add_availability_features(frame)
    frame = add_fixture_features(frame)
    frame = add_context_features(frame)

    # A player's first appearance has no prior gameweek to summarise.
    before = len(frame)
    frame = frame[frame["games_played"] > 0].copy()
    logger.info("dropped %d first-appearance rows with no history", before - len(frame))

    return frame


def feature_columns(frame: pd.DataFrame) -> list[str]:
    """The columns safe to train on.

    Anything describing the current gameweek's *outcome* is excluded, because
    those are the very things being predicted. The check is by construction —
    a feature is included only if it is lagged, a fixture property, or a static
    attribute — rather than by maintaining a blocklist that will drift.

    Args:
        frame: Output of build_training_table().

    Returns:
        Column names to use as model inputs.
    """
    safe_suffixes = tuple(f"_last{w}" for w in ROLLING_WINDOWS)
    explicit = {
        "games_played",
        "minutes_last",
        "started_last3",
        "minutes_share_last3",
        "is_home",
        "opponent_difficulty",
        "round",
        # Experiment 11: club form, rest, longer-run reliability and price.
        *(column for columns in CONTEXT_GROUPS.values() for column in columns),
    }

    return [
        column
        for column in frame.columns
        if column.endswith(safe_suffixes) or column.startswith("career_") or column in explicit
    ]


# --- Multi-season history -------------------------------------------------
#
# Everything above works on the current season, straight from the API. The
# functions below do the same job for the imported archive of completed
# seasons, which is the only way to have a training set before the season in
# progress has produced one.


def load_history(conn: sqlite3.Connection, seasons: tuple[str, ...] | None = None) -> pd.DataFrame:
    """Read imported past-season history, shaped like the live table.

    The archive is renamed rather than special-cased: `element` becomes a
    season-scoped `player_id`, so every feature function above works on this
    frame unchanged. That matters more than it looks — one code path means the
    no-leakage guarantee is tested once and holds for both.

    Args:
        conn: Open connection to fpl.db.
        seasons: Restrict to these season labels. Defaults to everything
            imported.

    Returns:
        One row per player per match, with `season` and a `period` column that
        orders gameweeks across season boundaries.
    """
    query = "SELECT * FROM player_gameweek_history"
    params: tuple[str, ...] = ()

    if seasons:
        placeholders = ", ".join("?" for _ in seasons)
        query += f" WHERE season IN ({placeholders})"
        params = seasons

    frame = pd.read_sql(f"{query} ORDER BY season, element, round", conn, params=params)

    if frame.empty:
        logger.warning("player_gameweek_history is empty — run scripts.import_history")
        return frame

    # 2024-25 introduced the Assistant Manager chip, which made *managers*
    # pickable assets with position "AM". They are not footballers, they have
    # no minutes, and leaving them in would train the model on 322 rows of a
    # different game entirely.
    if "position" in frame.columns:
        managers = ~frame["position"].isin(PLAYER_POSITIONS)
        if managers.any():
            logger.info(
                "dropped %d non-player rows (%s)",
                int(managers.sum()),
                ", ".join(sorted(frame.loc[managers, "position"].unique())),
            )
            frame = frame[~managers].copy()

    start_year = frame["season"].str.slice(0, 4).astype(int)
    frame["player_id"] = start_year * 100_000 + frame["element"]

    # A single monotonic clock across seasons, so a walk-forward split can run
    # from August 2022 to May 2026 without treating four different gameweek 5s
    # as the same point in time.
    frame["period"] = (start_year - start_year.min()) * 100 + frame["round"]

    return frame


def build_history_table(
    conn: sqlite3.Connection, seasons: tuple[str, ...] | None = None
) -> pd.DataFrame:
    """Build a modelling table from past-season history.

    Args:
        conn: Open connection to fpl.db.
        seasons: Restrict to these season labels.

    Returns:
        One row per player-gameweek with backward-looking features, ordered by
        `period`. First appearances are dropped, as in build_training_table().
    """
    frame = load_history(conn, seasons)
    if frame.empty:
        return frame

    frame = add_lagged_features(frame)
    frame = add_availability_features(frame)
    frame = add_fixture_features(frame)
    frame = add_context_features(frame)

    before = len(frame)
    frame = frame[frame["games_played"] > 0].copy()
    logger.info("dropped %d first-appearance rows with no history", before - len(frame))

    return frame.sort_values(["period", "player_id"]).reset_index(drop=True)
