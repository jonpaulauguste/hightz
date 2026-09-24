"""Over- and under-performance: what players scored against what their chances were worth.

**The idea.** Expected goals (xG) prices every chance by how often chances like
it go in. Summed over a run of matches it says how many goals a player's
chances were worth; the difference between that and what he actually scored is
finishing that will not reliably repeat. The same is true of assists (xA), and
at team level of clean sheets against expected goals conceded (xGC).

**Points, not goals.** A manager does not care about a goal, they care about
the four, five or six points it is worth. Every gap here is converted with the
real scoring rules, so a defender's lucky goal counts for more than a
forward's — which is what it does to a team.

**Attacking returns only, per player.** A clean sheet belongs to the whole
defence. Reporting it per player would show one team's luck four or five
times over, so clean sheets are measured once per club, in team_defence().

**Why assists are rescaled.** FPL awards assists far more generously than the
models behind xA define them — deflections, rebounds, penalties won all count.
Across every season with data, FPL gives about 1.4 assists per 1.0 xA, against
a goals-to-xG ratio of almost exactly one. Comparing raw assists to raw xA
would make nearly everybody look lucky, so xA is scaled by the league-wide
ratio before the comparison. The ratio is measured, not assumed; see
src/models/luck_evidence.py.
"""

from __future__ import annotations

import logging

import numpy as np
import pandas as pd

from src.models.scout import ASSIST_POINTS, GOAL_POINTS

logger = logging.getLogger(__name__)

# Minutes before a player's numbers are worth reporting at all. Three full
# matches: below it one lucky deflection is the whole story.
MIN_MINUTES = 270

# The upper tail of a Poisson beyond this many standard deviations carries
# nothing that survives rounding, so the probability grid stops there.
TAIL_SDS = 10

# Two sides play in a football match.
TEAMS_PER_FIXTURE = 2

# A player on for this long saw every goal his team conceded.
FULL_MATCH = 90


def poisson_pmf(rate: float, size: int) -> np.ndarray:
    """P(X = k) for k in 0..size-1, X ~ Poisson(rate).

    Built by recurrence rather than from factorials, which overflow long before
    a season's worth of chances does.
    """
    pmf = np.zeros(size)
    pmf[0] = np.exp(-rate)
    for k in range(1, size):
        pmf[k] = pmf[k - 1] * rate / k
    return pmf


def returns_tail(
    goals: int, assists: int, xg: float, xa: float, goal_points: int
) -> tuple[float, float]:
    """How unusual a player's attacking points are, given his chances.

    Treats goals as Poisson(xg) and assists as Poisson(xa), independently, and
    asks where the points he actually got from them fall in that distribution.
    A sum of per-match Poissons is itself Poisson, so this holds over any run
    of matches. It is an approximation — each shot is really its own coin with
    its own weight, which makes the true distribution slightly *narrower*, so
    these tails are, if anything, generous to luck.

    Args:
        goals: Goals scored.
        assists: FPL assists.
        xg: Expected goals over the same matches.
        xa: Expected FPL assists (xA already rescaled).
        goal_points: What a goal is worth in this player's position.

    Returns:
        (P(points >= observed), P(points <= observed)). Both include the
        observed value itself, so they sum to more than one.
    """
    observed = goals * goal_points + assists * ASSIST_POINTS

    def grid(rate: float, seen: int) -> int:
        return int(max(seen + 2, rate + TAIL_SDS * np.sqrt(rate) + 5))

    g_pmf = poisson_pmf(xg, grid(xg, goals))
    a_pmf = poisson_pmf(xa, grid(xa, assists))

    joint = np.outer(g_pmf, a_pmf)
    points = (
        np.arange(len(g_pmf))[:, None] * goal_points
        + np.arange(len(a_pmf))[None, :] * ASSIST_POINTS
    )

    at_least = float(joint[points >= observed].sum())
    at_most = float(joint[points <= observed].sum())
    return min(at_least, 1.0), min(at_most, 1.0)


def player_returns(rows: pd.DataFrame, assist_ratio: float) -> pd.DataFrame:
    """Attacking points against the points their chances were worth, per player.

    Args:
        rows: Per-player-per-match rows with `player_key`, `position`,
            `minutes`, `goals_scored`, `assists`, `expected_goals` and
            `expected_assists`. Only matches the player appeared in count.
        assist_ratio: FPL assists per unit of xA, league-wide.

    Returns:
        One row per player: `minutes`, `goals`, `xg`, `assists`, `xa` (raw),
        `xa_fpl` (rescaled), `points` and `x_points` (attacking only), `gap`
        (points minus x_points), and `p_over` / `p_under`, the two tails of
        returns_tail().
    """
    played = rows[rows["minutes"] > 0]
    columns = [
        "player_key", "position", "minutes", "goals", "xg", "assists", "xa",
        "xa_fpl", "points", "x_points", "gap", "p_over", "p_under",
    ]  # fmt: skip
    if played.empty:
        return pd.DataFrame(columns=columns)

    totals = played.groupby("player_key", as_index=False).agg(
        position=("position", "last"),
        minutes=("minutes", "sum"),
        goals=("goals_scored", "sum"),
        xg=("expected_goals", "sum"),
        assists=("assists", "sum"),
        xa=("expected_assists", "sum"),
    )

    goal_points = totals["position"].map(GOAL_POINTS)
    totals["xa_fpl"] = totals["xa"] * assist_ratio
    totals["points"] = totals["goals"] * goal_points + totals["assists"] * ASSIST_POINTS
    totals["x_points"] = totals["xg"] * goal_points + totals["xa_fpl"] * ASSIST_POINTS
    totals["gap"] = totals["points"] - totals["x_points"]

    tails = [
        returns_tail(int(g), int(a), float(xg), float(xa), int(gp))
        for g, a, xg, xa, gp in zip(
            totals["goals"],
            totals["assists"],
            totals["xg"],
            totals["xa_fpl"],
            goal_points,
            strict=True,
        )
    ]
    totals["p_over"] = [over for over, _ in tails]
    totals["p_under"] = [under for _, under in tails]

    return totals[columns]


def assist_ratio(rows: pd.DataFrame) -> float:
    """FPL assists per unit of xA, over the rows where xA was actually recorded.

    Args:
        rows: Per-player-per-match rows with `assists` and `expected_assists`,
            already restricted to recorded matches (see recorded()).

    Returns:
        The ratio. Raises if there is no xA to divide by, rather than
        returning a number that would silently flatter every player.
    """
    xa = float(rows["expected_assists"].sum())
    if xa <= 0:
        raise ValueError("no expected assists recorded; cannot calibrate assists")
    return float(rows["assists"].sum()) / xa


def recorded(rows: pd.DataFrame) -> pd.DataFrame:
    """Drop gameweeks in which expected goals were not recorded at all.

    FPL only began publishing xG partway through 2022-23. Before that, the
    columns exist and hold zero — and a zero xG against a real goal reads as
    the luckiest finish in history. A gameweek where the whole league's xG
    sums to nothing is missing data, not a league that created no chances.
    """
    keys = ["season", "round"] if "season" in rows.columns else ["round"]
    league_xg = rows.groupby(keys)["expected_goals"].transform("sum")
    return rows[league_xg > 0]


def team_matches(rows: pd.DataFrame) -> pd.DataFrame:
    """One row per team per match: expected goals conceded, and goals conceded.

    Expected goals conceded is the opponent's xG in the fixture (see
    src/features/teams.py for why it is not summed from players' own xGC).
    Goals conceded is read from any player who was on the pitch for the full
    match — their `goals_conceded` is then the team's, own goals included,
    which summing the opposition's goals would miss.

    Args:
        rows: Per-player-per-match rows with `fixture`, `team`, `round`,
            `minutes`, `expected_goals` and `goals_conceded`, and optionally
            `season`. `team` must be the side the player played for *in that
            match*, not the club they are at now.

    Returns:
        One row per team per fixture with `xgc`, `conceded` and `clean_sheet`.
    """
    keys = ["season", "fixture"] if "season" in rows.columns else ["fixture"]

    per_team = rows.groupby([*keys, "team"], as_index=False).agg(
        round=("round", "first"), xg=("expected_goals", "sum")
    )
    complete = per_team.groupby(keys)["team"].transform("size") == TEAMS_PER_FIXTURE
    per_team = per_team[complete].copy()
    per_team["xgc"] = per_team.groupby(keys)["xg"].transform("sum") - per_team["xg"]

    full_match = rows[rows["minutes"] >= FULL_MATCH]
    conceded = full_match.groupby([*keys, "team"])["goals_conceded"].max().rename("conceded")
    per_team = per_team.join(conceded, on=[*keys, "team"])

    missing = per_team["conceded"].isna()
    if missing.any():
        logger.warning("dropped %d team-matches with nobody on for 90 minutes", int(missing.sum()))
    per_team = per_team[~missing]

    per_team["conceded"] = per_team["conceded"].astype(int)
    per_team["clean_sheet"] = (per_team["conceded"] == 0).astype(int)
    return per_team.drop(columns=["xg"]).reset_index(drop=True)


def clean_sheet_tail(probabilities: np.ndarray, kept: int) -> tuple[float, float]:
    """Exact chance of keeping at least / at most `kept` clean sheets.

    Each match is its own coin with its own probability, so the count follows
    a Poisson-binomial distribution, computed exactly by building it up one
    match at a time.

    Returns:
        (P(count >= kept), P(count <= kept)).
    """
    distribution = np.array([1.0])
    for p in probabilities:
        distribution = np.convolve(distribution, [1 - p, p])
    return float(distribution[kept:].sum()), float(distribution[: kept + 1].sum())


def team_defence(matches: pd.DataFrame) -> pd.DataFrame:
    """Clean sheets kept against clean sheets their chances conceded predict.

    A match's clean-sheet probability is P(0 goals) under Poisson(xGC), which
    is e^-xGC. Summed over a run, that is how many clean sheets the defence
    earned; the rest is the opposition missing.

    Args:
        matches: Output of team_matches(), restricted to the window of interest.

    Returns:
        One row per team: `played`, `clean_sheets`, `x_clean_sheets`, `gap`,
        `conceded`, `xgc`, per-match rates, the tails of clean_sheet_tail(),
        and league ranks — `rank_xgc` (1 = conceded the fewest chances),
        `rank_clean_sheets` (1 = most kept) and `rank_conceded` (1 = fewest).
    """
    frame = matches.assign(p_clean=np.exp(-matches["xgc"]))

    teams = frame.groupby("team", as_index=False).agg(
        played=("fixture", "size"),
        clean_sheets=("clean_sheet", "sum"),
        x_clean_sheets=("p_clean", "sum"),
        conceded=("conceded", "sum"),
        xgc=("xgc", "sum"),
    )
    teams["gap"] = teams["clean_sheets"] - teams["x_clean_sheets"]
    teams["xgc_per_match"] = teams["xgc"] / teams["played"]
    teams["conceded_per_match"] = teams["conceded"] / teams["played"]

    tails = {
        team: clean_sheet_tail(group["p_clean"].to_numpy(), int(group["clean_sheet"].sum()))
        for team, group in frame.groupby("team")
    }
    teams["p_over"] = teams["team"].map(lambda t: tails[t][0])
    teams["p_under"] = teams["team"].map(lambda t: tails[t][1])

    # Per match, because clubs will have played different numbers of games.
    teams["rank_xgc"] = teams["xgc_per_match"].rank(method="min").astype(int)
    teams["rank_conceded"] = teams["conceded_per_match"].rank(method="min").astype(int)
    teams["rank_clean_sheets"] = (
        (teams["clean_sheets"] / teams["played"]).rank(method="min", ascending=False).astype(int)
    )

    return teams


def last_rounds(rows: pd.DataFrame, count: int) -> pd.DataFrame:
    """The rows from the most recent `count` gameweeks present."""
    if rows.empty:
        return rows
    latest = int(rows["round"].max())
    return rows[rows["round"] > latest - count]
