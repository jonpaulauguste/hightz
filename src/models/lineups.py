"""Predicted starting elevens, from who has been starting and who is fit.

The published eleven is arranged in the club's real formation by
`src/models/formation.py`. `last_shape` and `predict_xi` are the older method,
which counted FPL's four positions (GKP, DEF, MID, FWD) in the last eleven and
refilled the count. They stay as the yardstick the new one is measured against.

**Start probability** is a recency-weighted share of the club's recent matches
a player started, times FPL's own availability flag. The weights are chosen by
back-test, not by feel (see `evaluate`).

**Deputies** answer "if he is out, who comes in?" from the club's own history:
in the matches a regular starter missed, whose starts went up the most. That
is how a like-for-like replacement surfaces without any positional data — the
player who took the left-winger's place last time is, most often, the one who
takes it next time.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

POSITIONS = ("GKP", "DEF", "MID", "FWD")

ELEVEN = 11

# Recent matches, most recent first. Chosen by back-test over three seasons
# (scripts/lineups.py evidence): last match alone gets 79.5% of starters right,
# a 0.5/0.3/0.2 blend 78.9%, flat averages worse. This steep decay ties with
# last-match-only on accuracy but grades the players it is unsure about, which
# is what ranks rotation risks and replacements.
DEFAULT_WEIGHTS = (0.6, 0.25, 0.1, 0.05)

# A regular starter, for deputy-finding: started at least this share recently.
REGULAR = 0.6

# How much more often a deputy must start when the regular is out.
DEPUTY_LIFT = 0.3


def start_matrix(rows: pd.DataFrame) -> pd.DataFrame:
    """Team-matches by players: 1 where the player started, 0 where he did not.

    Args:
        rows: One team's per-player-per-match rows with `fixture`, `round`,
            `player_key` and `starts`.

    Returns:
        Indexed by fixture in match order (oldest first); a player absent from
        a match's rows did not start it.
    """
    order = rows.sort_values(["round", "fixture"])["fixture"].drop_duplicates()
    matrix = rows.pivot_table(
        index="fixture", columns="player_key", values="starts", aggfunc="max", fill_value=0
    )
    return matrix.reindex(order).fillna(0).clip(0, 1)


def start_probability(
    matrix: pd.DataFrame, weights: tuple[float, ...] = DEFAULT_WEIGHTS
) -> pd.Series:
    """Recency-weighted share of recent matches each player started.

    Early in a season a club may have played fewer matches than there are
    weights; the weights actually used are renormalised to sum to one.
    """
    if matrix.empty:
        return pd.Series(dtype=float)
    recent = matrix.iloc[::-1].iloc[: len(weights)]
    w = np.array(weights[: len(recent)], dtype=float)
    w = w / w.sum()
    return pd.Series(w @ recent.to_numpy(), index=matrix.columns)


def last_shape(matrix: pd.DataFrame, positions: pd.Series) -> dict[str, int]:
    """The shape of the most recent eleven, in FPL's position classes."""
    if matrix.empty:
        return {"GKP": 1, "DEF": 4, "MID": 4, "FWD": 2}
    starters = matrix.columns[matrix.iloc[-1] > 0]
    counts = positions.reindex(starters).value_counts()
    return {position: int(counts.get(position, 0)) for position in POSITIONS}


def predict_xi(probability: pd.Series, positions: pd.Series, shape: dict[str, int]) -> list:
    """The likeliest eleven in the given shape.

    If a class is short (injuries in a thin squad), the gap is filled with the
    likeliest remaining outfield players, so the prediction is always eleven.
    """
    chosen: list = []
    frame = pd.DataFrame({"p": probability, "position": positions.reindex(probability.index)})
    for position in POSITIONS:
        group = frame[frame["position"] == position].sort_values("p", ascending=False)
        chosen += group.index[: shape.get(position, 0)].tolist()

    missing = ELEVEN - len(chosen)
    if missing > 0:
        spare = frame[(frame["position"] != "GKP") & ~frame.index.isin(chosen)]
        chosen += spare.sort_values("p", ascending=False).index[:missing].tolist()
    return chosen


@dataclass
class Deputy:
    """Who started in a regular's place, and how often."""

    player: object
    lift: float
    matches: int


def deputies(matrix: pd.DataFrame, positions: pd.Series) -> dict:
    """For each regular starter, the teammate who starts when he does not.

    Looks only within the same position class, and only at matches the regular
    missed: a player whose start rate jumps in those matches is standing in.
    """
    if matrix.empty:
        return {}
    rates = matrix.mean()
    found = {}
    for regular in rates[rates >= REGULAR].index:
        missed = matrix[matrix[regular] == 0]
        if missed.empty:
            continue
        same = [
            p for p in matrix.columns if p != regular and positions.get(p) == positions.get(regular)
        ]
        if not same:
            continue
        lift = (missed[same].mean() - rates[same]).sort_values(ascending=False)
        if lift.iloc[0] >= DEPUTY_LIFT:
            found[regular] = Deputy(lift.index[0], float(lift.iloc[0]), len(missed))
    return found


def evaluate(rows: pd.DataFrame, weights: tuple[float, ...], min_history: int = 3) -> float:
    """Mean share of each actual eleven the prediction got right.

    Every team-match after `min_history` matches is predicted from the matches
    before it alone, in the shape of the previous eleven.

    Args:
        rows: Per-player-per-match rows with `season`, `team`, `fixture`,
            `round`, `player_key`, `position` and `starts`.
        weights: Recency weights to test.
        min_history: Matches a club needs before it is predicted.
    """
    hits: list[float] = []
    positions = rows.drop_duplicates(["season", "player_key"]).set_index(["season", "player_key"])[
        "position"
    ]

    for (season, _team), club in rows.groupby(["season", "team"]):
        matrix = start_matrix(club)
        club_positions = positions.loc[season]
        for i in range(min_history, len(matrix)):
            history = matrix.iloc[:i]
            actual = set(matrix.columns[matrix.iloc[i] > 0])
            if len(actual) != ELEVEN:
                continue
            xi = predict_xi(
                start_probability(history, weights),
                club_positions,
                last_shape(history, club_positions),
            )
            hits.append(len(actual & set(xi)) / ELEVEN)

    return float(np.mean(hits)) if hits else float("nan")


def evaluate_replacements(rows: pd.DataFrame, min_history: int = 3) -> dict[str, float]:
    """When a regular misses a match, how often does the predicted stand-in start?

    Compares the history-learned deputy with the simple alternative: the
    likeliest non-starter in the same position class.

    Returns:
        Hit rates for `deputy` (when one was found), `fallback` (the same
        cases, predicted the simple way), and `cases`.
    """
    positions = rows.drop_duplicates(["season", "player_key"]).set_index(["season", "player_key"])[
        "position"
    ]
    deputy_hits, fallback_hits = [], []

    for (season, _team), club in rows.groupby(["season", "team"]):
        matrix = start_matrix(club)
        club_positions = positions.loc[season]
        for i in range(min_history, len(matrix)):
            history, actual = matrix.iloc[:i], matrix.iloc[i]
            probability = start_probability(history)
            xi = set(predict_xi(probability, club_positions, last_shape(history, club_positions)))
            known = deputies(history, club_positions)
            for regular, deputy in known.items():
                if regular not in xi or actual.get(regular, 0) > 0:
                    continue  # predicted to start and did, or not a regular this week
                others = probability[
                    [
                        p
                        for p in probability.index
                        if p not in xi and club_positions.get(p) == club_positions.get(regular)
                    ]
                ]
                if others.empty:
                    continue
                deputy_hits.append(float(actual.get(deputy.player, 0) > 0))
                fallback_hits.append(float(actual.get(others.idxmax(), 0) > 0))

    return {
        "deputy": float(np.mean(deputy_hits)) if deputy_hits else float("nan"),
        "fallback": float(np.mean(fallback_hits)) if fallback_hits else float("nan"),
        "cases": len(deputy_hits),
    }
