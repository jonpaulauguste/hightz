"""Captaincy: not who scores most on average, but who is likeliest to haul.

The Scout's expected points is a mean. A captain's value is his points
doubled, and what decides a gameweek is the tail: the 15-pointer, not the
steady 6. Two players with the same mean can have very different chances of a
double-figure haul — a forward who either scores twice or blanks against a
defender who reliably collects a clean sheet and two bonus.

So each candidate's gameweek is simulated from the Scout's own ingredients,
with the correlations that matter kept intact:

- Clean sheet and goals-conceded come from the *same* draw of opposition goals.
- Bonus follows the player's own goals and assists, then is scaled so its
  average matches the Scout's bonus rate.
- A double gameweek is two simulated matches, summed.

The simulated mean reproducing the Scout's expected points is the unit test of
the whole thing: if it does not, the simulation is modelling a different game.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.models.scout import (
    APPEARANCE_60,
    APPEARANCE_SUB,
    ASSIST_POINTS,
    CLEAN_SHEET_POINTS,
    CONCEDED_PENALTY_PER,
    DEFCON_POINTS,
    DEFCON_THRESHOLD,
    GOAL_POINTS,
    SAVES_PER_POINT,
    poisson_at_least,
)

# Double figures before the armband: the conventional line for a haul.
HAUL = 10

# Two points or fewer is an appearance and nothing else: a blank.
BLANK = 2

# Simulated gameweeks per player: enough that a 5% haul chance is stable to
# about a third of a percentage point.
DRAWS = 20_000

# Bonus is 3 at most, and in a match with two goals it usually is.
MAX_BONUS = 3


def simulate(fixtures: pd.DataFrame, draws: int = DRAWS, seed: int = 0) -> np.ndarray:
    """Simulated points for one player's gameweek.

    Args:
        fixtures: The Scout's projection rows for one player in one gameweek —
            one row per fixture, with `position`, `p60`, `p_play`, `xg90`,
            `xa90`, `team_goals`, `team_xg`, `opponent_goals`, `dc90`,
            `saves90` and `bonus_rate`.
        draws: Simulated gameweeks.
        seed: For reproducible numbers on the page.

    Returns:
        An array of `draws` point totals, before any captaincy multiplier.
    """
    rng = np.random.default_rng(seed)
    total = np.zeros(draws)

    for row in fixtures.itertuples():
        position = row.position
        p60 = float(np.clip(row.p60, 0, 1))
        p_play = float(np.clip(max(row.p_play, row.p60), 0, 1))

        u = rng.random(draws)
        full = u < p60
        cameo = (u >= p60) & (u < p_play)

        # The same attack scaling the Scout applies to this fixture.
        scale = float(np.clip(row.team_goals / max(row.team_xg, 0.1), 0.3, 3.0))
        goals = np.where(full, rng.poisson(max(row.xg90, 0) * scale, draws), 0)
        assists = np.where(full, rng.poisson(max(row.xa90, 0) * scale, draws), 0)

        points = full * APPEARANCE_60 + cameo * APPEARANCE_SUB
        points = points + goals * GOAL_POINTS[position] + assists * ASSIST_POINTS

        # One draw of what the opposition scores drives both the clean sheet
        # and the conceded penalty, so they can never contradict each other.
        conceded = rng.poisson(max(row.opponent_goals, 0), draws)
        points = points + full * (conceded == 0) * CLEAN_SHEET_POINTS[position]
        if position in ("GKP", "DEF"):
            points = points - full * (conceded // CONCEDED_PENALTY_PER)

        if position == "GKP":
            saves = rng.poisson(max(np.nan_to_num(row.saves90), 0), draws)
            points = points + full * (saves // SAVES_PER_POINT)

        bar = DEFCON_THRESHOLD[position]
        p_defcon = poisson_at_least(np.array([max(np.nan_to_num(row.dc90), 0)]), int(bar))[0]
        points = points + full * (rng.random(draws) < p_defcon) * DEFCON_POINTS

        points = points + _bonus(goals, assists, full, float(np.nan_to_num(row.bonus_rate)), rng)
        total += points

    return total


def _bonus(
    goals: np.ndarray,
    assists: np.ndarray,
    full: np.ndarray,
    rate: float,
    rng: np.random.Generator,
) -> np.ndarray:
    """Bonus that follows the player's returns, with the Scout's average.

    A raw score of two per goal and one per assist, capped at three, puts the
    bonus where it really lands. It is then scaled so that its average over
    the simulation equals the Scout's bonus rate — which also covers the bonus
    a defender earns with no returns at all, via a small floor for any full
    appearance.
    """
    raw = np.minimum(2 * goals + assists, MAX_BONUS).astype(float) * full
    floor = 0.3 * full  # bonus from defensive work and passing, not returns
    raw = raw + floor
    mean_raw = raw.mean()
    if rate <= 0 or mean_raw <= 0:
        return np.zeros_like(raw)

    expected = raw * (rate * full.mean() / mean_raw)
    # Round stochastically so the average survives turning into whole points.
    whole = np.floor(expected)
    whole += rng.random(len(expected)) < (expected - whole)
    return np.minimum(whole, MAX_BONUS)


def summarise(points: np.ndarray) -> dict[str, float]:
    """The numbers a captaincy decision turns on, from simulated points."""
    return {
        "mean": float(points.mean()),
        "p_haul": float((points >= HAUL).mean()),
        "p_blank": float((points <= BLANK).mean()),
        "p90": float(np.percentile(points, 90)),
    }
