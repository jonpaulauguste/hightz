"""Match odds from two expected-goals figures.

Goals for each side are treated as independent Poisson counts with the
Scout's expected goals for that fixture (`team_goals`, which already allows
for both attacks, both defences and home advantage). From the grid of
scorelines everything a manager asks follows: who wins, how likely a clean
sheet is, whether both teams score, and the likeliest scores.

A known simplification: real low scores are slightly correlated, so
independent Poissons under-count draws a little (the Dixon-Coles
correction). The back-test in scripts/lineups.py measures how much it
matters here.
"""

from __future__ import annotations

import numpy as np

# Goals per side the grid runs to. At fifteen the probability cut off is
# around 1e-10 even for a strong attack, so renormalising changes nothing
# that could show on the page (at ten it moved clean-sheet odds by 3e-5).
MAX_GOALS = 15


def poisson(rate: float, size: int = MAX_GOALS + 1) -> np.ndarray:
    """P(X = k) for k in 0..size-1, by recurrence (no factorials)."""
    pmf = np.zeros(size)
    pmf[0] = np.exp(-max(rate, 0.0))
    for k in range(1, size):
        pmf[k] = pmf[k - 1] * rate / k
    return pmf


def score_grid(home: float, away: float) -> np.ndarray:
    """P(home scores i, away scores j), renormalised so the grid sums to one."""
    grid = np.outer(poisson(home), poisson(away))
    return grid / grid.sum()


def match_odds(home: float, away: float, top: int = 3) -> dict:
    """Outcome, clean-sheet and scoreline probabilities for one match.

    Args:
        home: Expected goals for the home side.
        away: Expected goals for the away side.
        top: How many of the likeliest scorelines to return.

    Returns:
        `home_win`, `draw`, `away_win`, `home_clean_sheet`,
        `away_clean_sheet`, `btts` and `scores` (the `top` likeliest, as
        home, away, probability).
    """
    grid = score_grid(home, away)
    home_win = float(np.tril(grid, -1).sum())  # i > j: below the diagonal
    away_win = float(np.triu(grid, 1).sum())
    likeliest = np.dstack(np.unravel_index(np.argsort(grid, axis=None)[::-1][:top], grid.shape))[0]

    return {
        "home_win": home_win,
        "draw": float(np.trace(grid)),
        "away_win": away_win,
        "home_clean_sheet": float(grid[:, 0].sum()),
        "away_clean_sheet": float(grid[0, :].sum()),
        "btts": float(grid[1:, 1:].sum()),
        "scores": [(int(i), int(j), float(grid[i, j])) for i, j in likeliest],
    }
