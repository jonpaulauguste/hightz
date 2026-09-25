"""Expected points for a player in a fixture, built from FPL's own scoring rules.

**Why this is not a gradient-boosted regressor.** One gameweek has been played.
A model that learns its own weights needs enough of the current season to learn
from, and in August there isn't any — so the useful structure has to come from
somewhere other than the data. It comes from the rulebook: a goal is worth six
points to a defender and four to a forward, a clean sheet is worth four or one
or nothing, and appearing for an hour is worth two. Those are facts, not
parameters, and encoding them means the model is already right about the parts
nobody needs to estimate.

What is left to estimate is smaller and better behaved: how often does this
player get a chance, how good is his team at creating them, and how bad is the
opponent at stopping them. Each of those is a rate, each stabilises quickly,
and each can be shrunk toward a sensible prior while the sample is thin.

It also means every number can be explained, which matters for a page whose
whole job is to argue for a transfer.

The estimate that *is* learned comes from the minutes model — the probability
of playing an hour, which the EDA identified as the dominant term.

Points sources modelled, with the rule each implements:

    appearance      2 points for 60 minutes, 1 for less
    goals           6 / 6 / 5 / 4 by position, from xG per 90
    assists         3 points, from xA per 90
    clean sheets    4 / 4 / 1 / 0, from opponent-adjusted xGC via Poisson
    goals conceded  -1 per 2 conceded, keepers and defenders only
    saves           1 per 3, keepers only
    defensive work  2 points at 10 actions (DEF) or 12 (MID, FWD), with
                    match-to-match counts negative binomial, not Poisson
    bonus           from the player's own historical rate
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

POSITIONS = ("GKP", "DEF", "MID", "FWD")

# The scoring rules. Not parameters — these are the game.
GOAL_POINTS = {"GKP": 10, "DEF": 6, "MID": 5, "FWD": 4}
ASSIST_POINTS = 3
CLEAN_SHEET_POINTS = {"GKP": 4, "DEF": 4, "MID": 1, "FWD": 0}
APPEARANCE_60 = 2
APPEARANCE_SUB = 1
CONCEDED_PENALTY_PER = 2
SAVES_PER_POINT = 3
DEFCON_POINTS = 2
DEFCON_THRESHOLD = {"GKP": 99, "DEF": 10, "MID": 12, "FWD": 12}

# How much more a player's defensive-action count swings from match to match
# than Poisson allows (variance / mean). Measured on 2025-26, players with 15+
# full matches: median 1.40 for defenders (77 players), 1.08 for midfielders
# (50). Forwards had five qualifying players, too few to trust, so they take
# the midfield figure. Poisson (1.0) overrated a defender averaging 11 a match
# — predicted 71% to clear the bar, 58% did — and underrated the ones
# averaging 7. See model-log Experiment 7.
DEFCON_DISPERSION = {"GKP": 1.0, "DEF": 1.4, "MID": 1.1, "FWD": 1.1}

# Minutes of evidence before a player's own rate is trusted over the prior.
# At 500 the current season carries half the weight once a player has started
# about six matches, which is roughly when a per-90 rate stops swinging wildly.
SHRINK_MINUTES = 500

# ...but how far to trust this season depends on what it is weighed against,
# and on the stat. Swept on the archive (scripts/rate_shrinkage.py, model-log
# Experiment 7), predicting each player's rate over the rest of a season:
#
# - Against his *own* last season, the best value was about 750 for every
#   rate but bonus (1,500): 38 matches of the same player are worth more than
#   five, and trusting this season alone gave 2.5-2.8x the error. It still
#   takes over as the season goes: 37% at Gameweek 5, 70% by midseason.
# - Against a *positional mean* (a player new to the league), much less:
#   the league's average defender says little about this one, so his own
#   matches win sooner. Defensive contributions, about ten a match, settle
#   fastest (270); saves and bonus are noisy (1,500); xG and xA sit at 500.
#   His club's regulars were a worse starting point than the league's.
#
# Round values in each flat region, not the exact minimum.
SHRINK_PERSONAL = {
    "xg90": 750,
    "xa90": 750,
    "dc90": 750,
    "saves90": 750,
    "bonus_rate": 1500,
}
SHRINK_POSITIONAL = {
    "xg90": SHRINK_MINUTES,
    "xa90": SHRINK_MINUTES,
    "dc90": 270,
    "saves90": 1500,
    "bonus_rate": 1500,
}

# Home advantage, as a multiplier on expected goals. Long-run Premier League
# home teams score about 12% more than the same sides away.
HOME_ATTACK = 1.06
AWAY_ATTACK = 0.94

# How far to trust a team's recent attack and defence ratings over the league
# average, before they are combined; 1.0 trusts them fully. Six-match ratings
# are noisy, and multiplying one side's attack by the other's defence
# compounds two extremes: at 1.0 a predicted 58% clean sheet came off 39% of
# the time. Swept over 991 matches (2023-24 to 2025-26) — 0.6 was best on all
# three measures at once: match-odds Brier 0.610 -> 0.604, clean-sheet
# calibration error 0.051 -> 0.016, and the scout's own shortlist back-test
# 4.654 -> 4.695. Anything from 0.5 to 0.8 is close, so this is not a
# knife-edge fit. See model-log Experiment 6.
TEAM_WEIGHT = 0.6


@dataclass
class Context:
    """League-wide averages, so team quality can be expressed as a multiplier."""

    mean_team_xg: float
    mean_team_xgc: float

    @classmethod
    def from_totals(cls, totals: pd.DataFrame) -> Context:
        """Derive the averages from per-team match totals."""
        if totals.empty:
            return cls(mean_team_xg=1.35, mean_team_xgc=1.35)
        return cls(
            mean_team_xg=float(totals["xg"].mean()),
            mean_team_xgc=float(totals["xgc"].mean()),
        )


def shrink(
    observed: pd.Series,
    minutes: pd.Series,
    prior: pd.Series,
    threshold: float | pd.Series = SHRINK_MINUTES,
) -> pd.Series:
    """Blend a player's own rate with a prior, weighted by how much he has played.

    The whole early-season problem in one function. After one match a per-90
    rate is one match's noise; after twenty it is a description of the player.
    The weight moves from prior to observed as the minutes accumulate, rather
    than flipping at some arbitrary cut-off.

    Args:
        observed: The player's rate this season.
        minutes: Minutes played this season.
        prior: What to fall back on — last season's rate, or a positional mean.
        threshold: Minutes at which observed and prior carry equal weight.

    Returns:
        The blended rate.
    """
    weight = minutes.fillna(0).clip(lower=0) / (minutes.fillna(0).clip(lower=0) + threshold)
    return weight * observed.fillna(prior) + (1 - weight) * prior


def poisson_zero(rate: pd.Series | np.ndarray) -> np.ndarray:
    """Probability of conceding nothing, given an expected number of goals.

    Goals arrive roughly as a Poisson process, so the chance of none in a match
    is exp(-expected). It is the standard model for this and it is good enough:
    a clean sheet is a coarse event and the error in the xGC estimate dominates
    anything lost in the distributional assumption.
    """
    return np.exp(-np.clip(np.asarray(rate, dtype=float), 0, None))


def poisson_at_least(rate: np.ndarray, threshold: int) -> np.ndarray:
    """Probability of at least `threshold` events, for the defensive bonus.

    Computed as one minus the cumulative mass below the threshold, summed
    directly. The thresholds are small (10 and 12), so this stays cheap.
    """
    rate = np.clip(np.asarray(rate, dtype=float), 1e-9, None)
    below = np.zeros_like(rate)
    term = np.exp(-rate)

    for k in range(threshold):
        below += term
        term = term * rate / (k + 1)

    return np.clip(1.0 - below, 0.0, 1.0)


def defcon_clear_probability(rate: np.ndarray, position: str) -> np.ndarray:
    """Chance of reaching the defensive-contribution bar in a full match.

    Negative binomial with the variance / mean ratio in DEFCON_DISPERSION:
    the same mean as Poisson, fatter on both sides. With a ratio p = 1/phi
    and size r = mean / (phi - 1), the probabilities step up by
    P(k + 1) = P(k) * (k + r) / (k + 1) * (1 - p).

    Args:
        rate: Expected defensive actions in a full match.
        position: Sets both the bar and the dispersion.

    Returns:
        P(actions >= bar), one per rate.
    """
    threshold = DEFCON_THRESHOLD[position]
    phi = DEFCON_DISPERSION[position]
    if phi <= 1.0:
        return poisson_at_least(rate, threshold)

    mean = np.clip(np.asarray(rate, dtype=float), 1e-9, None)
    p = 1.0 / phi
    size = mean / (phi - 1.0)
    term = p**size  # P(X = 0)
    below = np.zeros_like(mean)
    for k in range(threshold):
        below += term
        term = term * (k + size) / (k + 1) * (1 - p)
    return np.clip(1.0 - below, 0.0, 1.0)


def poisson_floor_mean(rate: pd.Series | np.ndarray, per: int) -> np.ndarray:
    """E[floor(X / per)] for X ~ Poisson(rate): points paid per *complete* `per`.

    FPL pays a keeper a point per three saves and docks a defender a point per
    two goals conceded — whole units only. Taking E[X] / per instead charges a
    defender half a point for conceding once, which the game never does; over
    a gameweek that over-penalised every defender by about 7%.
    """
    rate = np.clip(np.asarray(rate, dtype=float), 0, None)
    total = np.zeros_like(rate)
    term = np.exp(-rate)  # P(X = 0)
    # Rates here are a handful of goals or saves; 60 terms leaves no tail.
    for k in range(1, 60):
        term = term * rate / k
        total += (k // per) * term
    return total


def expected_points(players: pd.DataFrame, context: Context) -> pd.DataFrame:
    """Expected FPL points for each player in one upcoming fixture.

    Args:
        players: One row per player per fixture, with columns:
            `position`, `p60`, `p_play`, `xg90`, `xa90`, `dc90`, `saves90`,
            `bonus_rate`, `team_xg`, `team_xgc`, `opponent_xg`, `opponent_xgc`,
            `is_home`.
        context: League averages for scaling team quality.

    Returns:
        The frame with a column per points source and a total `xp`.
    """
    if players.empty:
        return players.assign(xp=pd.Series(dtype=float))

    frame = players.copy()

    # How many goals this side is expected to score in this match, and concede.
    # A team's own attack and the opponent's defence are both evidence about
    # the same quantity, so they are combined multiplicatively around the
    # league average rather than one being picked over the other.
    home = np.where(frame["is_home"].astype(bool), HOME_ATTACK, AWAY_ATTACK)

    def regressed(rating: pd.Series, mean: float) -> pd.Series:
        """A team rating pulled toward the league average by TEAM_WEIGHT."""
        return mean + TEAM_WEIGHT * (rating - mean)

    team_xg = regressed(frame["team_xg"], context.mean_team_xg)
    team_xgc = regressed(frame["team_xgc"], context.mean_team_xgc)
    opponent_xg = regressed(frame["opponent_xg"], context.mean_team_xg)
    opponent_xgc = regressed(frame["opponent_xgc"], context.mean_team_xgc)

    team_goals = (team_xg * (opponent_xgc / context.mean_team_xgc).clip(0.4, 2.0) * home).clip(
        0.1, 5.0
    )
    opponent_goals = (
        opponent_xg * (team_xgc / context.mean_team_xgc).clip(0.4, 2.0) * (1 / home)
    ).clip(0.1, 5.0)

    frame["team_goals"] = team_goals
    frame["opponent_goals"] = opponent_goals

    # The player's share of his team's chances, scaled to what this fixture is
    # expected to produce. A striker in a side facing a leaky defence gets more
    # than his season rate; the same striker against the best defence gets less.
    attack_scale = (team_goals / frame["team_xg"].clip(lower=0.1)).clip(0.3, 3.0)
    minutes_share = frame["p60"].clip(0, 1)

    goal_value = frame["position"].map(GOAL_POINTS).astype(float)
    frame["xp_goals"] = frame["xg90"] * attack_scale * minutes_share * goal_value
    frame["xp_assists"] = frame["xa90"] * attack_scale * minutes_share * ASSIST_POINTS

    # Appearance points: two for an hour, one for anything less.
    frame["xp_appearance"] = (
        frame["p60"] * APPEARANCE_60
        + (frame["p_play"] - frame["p60"]).clip(lower=0) * APPEARANCE_SUB
    )

    clean_sheet = poisson_zero(opponent_goals)
    frame["clean_sheet_probability"] = clean_sheet
    frame["xp_clean_sheet"] = (
        clean_sheet * frame["position"].map(CLEAN_SHEET_POINTS).astype(float) * frame["p60"]
    )

    # Conceding costs keepers and defenders a point per two goals. Only counted
    # while on the pitch, so it scales with the chance of playing the hour.
    defensive = frame["position"].isin(["GKP", "DEF"])
    frame["xp_conceded"] = np.where(
        defensive,
        -poisson_floor_mean(opponent_goals, CONCEDED_PENALTY_PER) * frame["p60"],
        0.0,
    )

    frame["xp_saves"] = np.where(
        frame["position"] == "GKP",
        poisson_floor_mean(frame["saves90"].fillna(0), SAVES_PER_POINT) * minutes_share,
        0.0,
    )

    # Defensive contributions are a threshold, not a rate: nine actions score
    # nothing, ten score two. So the value is the probability of clearing the
    # bar — *while playing*, times the chance of playing. Blending the chance
    # of playing into the rate first gives a different number, because a
    # threshold is not linear (Jensen's inequality).
    per_match = frame["dc90"].fillna(0).to_numpy()
    clears = np.zeros(len(frame))
    for position in POSITIONS:
        rows = (frame["position"] == position).to_numpy()
        if rows.any():
            clears[rows] = defcon_clear_probability(per_match[rows], position)
    frame["xp_defensive"] = clears * minutes_share.to_numpy() * DEFCON_POINTS

    frame["xp_bonus"] = frame["bonus_rate"].fillna(0) * minutes_share

    sources = [
        "xp_appearance",
        "xp_goals",
        "xp_assists",
        "xp_clean_sheet",
        "xp_conceded",
        "xp_saves",
        "xp_defensive",
        "xp_bonus",
    ]
    frame["xp"] = frame[sources].sum(axis=1)

    return frame
