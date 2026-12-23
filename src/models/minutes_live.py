"""The minutes model, applied to the season in progress.

Experiment 9 found the trained minutes model (src.models.minutes) a better
judge of who will play an hour than the Scout's heuristic, across two
back-tested seasons. This is the piece that puts it to work: train on the four
archived seasons plus every finished match this season, then predict each
player's *next* match.

Predicting the next match needs a row for it, and that row must be built the
same way as every training row, or the model is being asked a question in a
different language from the one it learned. So each player gets one extra,
outcome-free row appended after his last match, and the ordinary feature
builders (src.features.build) compute its lagged features exactly as they
would for a real one. Only the fixture columns are filled in by hand, from his
club's next fixture.

The archive lives in a gitignored database built by scripts.import_history.
Where it is missing, `predict_next` returns nothing and the Scout keeps its
heuristic: a model trained on a dozen gameweeks has not been validated, and
the heuristic has.
"""

from __future__ import annotations

import logging
import sqlite3

import numpy as np
import pandas as pd

from src.features.build import (
    add_availability_features,
    add_fixture_features,
    add_lagged_features,
    build_history_table,
    feature_columns,
    load_gameweeks,
)
from src.features.minutes_context import add_context_features, upcoming_context
from src.ingestion.database import STILL_TO_PICK
from src.models.minutes import (
    CLASS_NAMES,
    FULL,
    FULL_MINUTES,
    OUT,
    TARGET,
    MinutesModel,
    baseline_probability_full,
)

logger = logging.getLogger(__name__)

# Below this many archived rows the archive is not really there.
MIN_ARCHIVE_ROWS = 50_000

# Columns describing a match's outcome, blanked on the row being predicted.
_FIXTURE_COLUMNS = ("team_h_difficulty", "team_a_difficulty", "fixture_id", "team_h", "team_a")


def _features(frame: pd.DataFrame) -> pd.DataFrame:
    """Every feature the model trains on, for this season's table."""
    frame = add_fixture_features(add_availability_features(add_lagged_features(frame)))
    return add_context_features(frame)


def next_rows(
    played: pd.DataFrame, next_fixture: pd.DataFrame, prices: pd.Series | None = None
) -> pd.DataFrame:
    """One outcome-free row per player, after his last match, with features computed.

    Args:
        played: load_gameweeks() for this season.
        next_fixture: `team_id`, `is_home`, `opponent_difficulty`,
            `opponent` and `kickoff_time` for each club's next match.
        prices: Current price in £m by player id. This season's table holds
            none, so the row being predicted takes today's.

    Returns:
        One row per player who has played this season, carrying the model's
        feature columns for his next match.
    """
    last = played.sort_values("round").groupby("player_id", as_index=False).tail(1).copy()
    future = last[["player_id", "position", "team_id", "round"]].copy()
    future["round"] = future["round"] + 1
    future["was_home"] = False
    future["_next"] = True

    frame = pd.concat([played.assign(_next=False), future], ignore_index=True)
    frame = _features(frame)

    rows = frame[frame["_next"]].drop(columns=["_next"]).copy()
    fixture = next_fixture.drop_duplicates("team_id").set_index("team_id")
    rows["is_home"] = rows["team_id"].map(fixture["is_home"]).astype(float)
    rows["opponent_difficulty"] = rows["team_id"].map(fixture["opponent_difficulty"]).astype(float)

    if {"opponent", "kickoff_time"} <= set(next_fixture.columns):
        context = upcoming_context(played, next_fixture.drop_duplicates("team_id"))
        for column in context.columns:
            rows[column] = rows["team_id"].map(context[column]).astype(float)
    if prices is not None:
        rows["price"] = rows["player_id"].map(prices).astype(float)
    return rows


def training_table(conn: sqlite3.Connection) -> pd.DataFrame:
    """The archive plus this season's finished matches, as one table."""
    archive = build_history_table(conn)
    if len(archive) < MIN_ARCHIVE_ROWS:
        return pd.DataFrame()

    current = load_gameweeks(conn)
    if not current.empty:
        current = _features(current)
        current = current[current["games_played"] > 0]
        # Career features are within a season in the archive (player ids are
        # season-scoped there); this season's are already, so they line up.
        current = current.assign(season="current")
    return pd.concat([archive, current], ignore_index=True, sort=False)


def next_fixtures(conn: sqlite3.Connection) -> pd.DataFrame:
    """Each club's first match after the next deadline: venue, opponent, kick-off, difficulty."""
    fixtures = pd.read_sql(
        f"""
        SELECT event, kickoff_time, team_h, team_a, team_h_difficulty, team_a_difficulty
        FROM fixtures WHERE finished = 0 AND event IS NOT NULL
          AND {STILL_TO_PICK.format(event="event")}
        ORDER BY event, kickoff_time
        """,
        conn,
    )
    keep = ["event", "team_id", "is_home", "opponent_difficulty", "opponent", "kickoff_time"]
    home = fixtures.rename(
        columns={
            "team_h": "team_id",
            "team_a": "opponent",
            "team_h_difficulty": "opponent_difficulty",
        }
    )
    home = home.assign(is_home=1)[keep]
    away = fixtures.rename(
        columns={
            "team_a": "team_id",
            "team_h": "opponent",
            "team_a_difficulty": "opponent_difficulty",
        }
    )
    away = away.assign(is_home=0)[keep]
    both = pd.concat([home, away]).sort_values("event", kind="stable")
    return both.drop_duplicates("team_id")


def predict_next(conn: sqlite3.Connection) -> pd.DataFrame:
    """P(60+) and P(plays) in each player's next match, from the trained model.

    Returns:
        `player_key`, `p60`, `p_play`; empty if the archive is missing or no
        match has been played this season.
    """
    train = training_table(conn)
    if train.empty:
        logger.warning(
            "minutes model: no archive in the database, so the Scout keeps its heuristic. "
            "Import it with: python -m scripts.import_history"
        )
        return pd.DataFrame(columns=["player_key", "p60", "p_play"])

    played = load_gameweeks(conn)
    if played.empty:
        return pd.DataFrame(columns=["player_key", "p60", "p_play"])

    features = feature_columns(train)
    model = MinutesModel(features).fit(train[train[TARGET].notna()])
    prices = pd.read_sql("SELECT id, now_cost FROM players", conn).set_index("id")["now_cost"] / 10
    rows = next_rows(played, next_fixtures(conn), prices)
    proba = model.predict_proba(rows)
    logger.info("minutes model: trained on %d rows, predicted %d players", len(train), len(rows))

    return pd.DataFrame(
        {
            "player_key": rows["player_id"].to_numpy(),
            "p60": np.clip(proba[CLASS_NAMES[FULL]].to_numpy(), 0.0, 1.0),
            "p_play": np.clip(1.0 - proba[CLASS_NAMES[OUT]].to_numpy(), 0.0, 1.0),
        }
    )


def season_check(conn: sqlite3.Connection, bins: int = 5) -> dict | None:
    """How the minutes model has done on this season, which it never trained on.

    One fit on the archive alone, then every finished match this season scored
    against it, exactly as Experiment 3 did. That makes every row out of
    sample, at the cost of ignoring what this season has taught the model so
    far — so this is, if anything, harsher than the model the Scout runs.

    Args:
        conn: Open connection to fpl.db.
        bins: Equal-width probability buckets for the calibration table.

    Returns:
        `rows`, `brier`, `brierNaive` and `calibration` (predicted, observed,
        count per bucket); None if the archive or this season is missing.
    """
    archive = build_history_table(conn)
    if len(archive) < MIN_ARCHIVE_ROWS:
        return None

    current = load_gameweeks(conn)
    if current.empty:
        return None
    current = _features(current)
    current = current[(current["games_played"] > 0) & current[TARGET].notna()]
    if current.empty:
        return None

    model = MinutesModel(feature_columns(archive)).fit(archive[archive[TARGET].notna()])
    p60 = np.clip(model.predict_proba(current)[CLASS_NAMES[FULL]].to_numpy(), 0.0, 1.0)
    full = (current[TARGET].to_numpy() >= FULL_MINUTES).astype(float)
    naive = baseline_probability_full(current)

    edges = np.linspace(0, 1, bins + 1)
    buckets = np.clip(np.digitize(p60, edges[1:-1]), 0, bins - 1)
    calibration = [
        {
            "predicted": round(float(p60[buckets == b].mean()), 3),
            "observed": round(float(full[buckets == b].mean()), 3),
            "n": int((buckets == b).sum()),
        }
        for b in range(bins)
        if (buckets == b).any()
    ]

    return {
        "rows": len(current),
        "brier": round(float(((p60 - full) ** 2).mean()), 4),
        "brierNaive": round(float(((naive - full) ** 2).mean()), 4),
        "calibration": calibration,
    }
