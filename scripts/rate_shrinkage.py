"""How far to trust a player's own per-90 rates early in a season, stat by stat.

The Scout blends each player's observed rate with a prior, weighting the
observed rate by minutes / (minutes + k). Until now every stat used the same
k = 500 minutes, and a player with no previous Premier League season fell back
to a positional mean that — through a bug — was zero for the first five
gameweeks. This experiment asks, on the history archive:

1. Which fallback predicts the rest of a season better for a player with no
   prior: zero, or the mean of his position's regulars?
2. What k is best for each stat? A stat counted ten times a match (defensive
   contributions) should settle far faster than one counted a tenth of a time
   (expected goals), because its per-match noise is small next to the real
   differences between players.

Method: at a cutoff gameweek, estimate each player's rate from the matches so
far, then compare with his actual rate over the rest of the season. Error is
squared, weighted by the minutes he played afterwards, over players who
played at least 450 minutes afterwards so the truth is itself measured.
Nothing after the cutoff is used to form an estimate.

Part two asks the same with the prior the live Scout actually uses for most
players — his own previous season — and so tests two objections directly:

3. Should this season count for more once a few gameweeks are in? If so the
   best k with a personal prior is small, and "this season only" (k near
   zero) is close to the best.
4. For a player new to the league, is his club's regulars in the same
   position a better starting point than the league's? Teams that defend deep
   make more defensive actions, so it might be.

Players are linked across seasons by name; the archive re-numbers them every
summer. 2025-26 defensive contributions take their 2024-25 prior from FPL's
own season summaries (player_seasons), the only source that has it.

Also checks the Poisson assumption behind the defensive-contribution
threshold: if match-to-match counts are more spread out than Poisson, the
chance of clearing 10 is misjudged.

Run: python -m scripts.rate_shrinkage
"""

from __future__ import annotations

import itertools
import sqlite3
import sys
from typing import NamedTuple

import numpy as np
import pandas as pd

from src.models.scout import defcon_clear_probability, poisson_at_least

DB = "data/fpl.db"
STATS = {
    "dc90": "defensive_contribution",
    "xg90": "expected_goals",
    "xa90": "expected_assists",
    "saves90": "saves",
    "bonus_rate": "bonus",
}
CUTOFFS = (3, 5, 8, 12)
KS = (60, 120, 180, 270, 360, 500, 750, 1000, 1500)
PERSONAL_KS = (15, 60, 120, 180, 270, 360, 500, 750, 1000, 1500, 2500)
# A previous season counts as a personal prior from this many minutes.
MIN_PRIOR_MINUTES = 450
MIN_TRUTH_MINUTES = 450
FULL_MATCH = 90
DEFENDER_BAR = 10
MIN_FULL_MATCHES = 15
CURRENT_K = 500
# A regular, for the positional mean: at least 60% of the minutes the busiest
# player has had by the cutoff. Defined from the first gameweek on.
REGULAR_SHARE = 0.6


def load(conn: sqlite3.Connection) -> pd.DataFrame:
    """Per-player-per-match rows from the archive, with the stats compared here."""
    return pd.read_sql(
        """
        SELECT season, element AS player, name, team, position, round, minutes,
               defensive_contribution, expected_goals, expected_assists, saves, bonus
        FROM player_gameweek_history
        WHERE position IN ('GKP', 'DEF', 'MID', 'FWD')
        """,
        conn,
    )


def split(rows: pd.DataFrame, cutoff: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Totals per player before and after a cutoff gameweek.

    Args:
        rows: One season's rows.
        cutoff: Last gameweek counted as "so far".

    Returns:
        (before, after), each one row per player with minutes and stat totals.
    """
    columns = ["minutes", *STATS.values()]
    earlier = rows[rows["round"] <= cutoff]
    before = earlier.groupby("player", as_index=False)[columns].sum()
    labels = earlier.sort_values("round").groupby("player")[["name", "team", "position"]].last()
    before = before.merge(labels, left_on="player", right_index=True, how="left")
    after = rows[rows["round"] > cutoff].groupby("player", as_index=False)[columns].sum()
    return before, after


def estimate(
    before: pd.DataFrame,
    stat: str,
    k: float,
    fallback: str,
    personal: pd.Series | None = None,
) -> pd.Series:
    """Shrunk per-90 rate from the matches so far.

    Args:
        before: Totals up to the cutoff.
        stat: Raw column to rate.
        k: Minutes at which observed and the prior carry equal weight.
        fallback: For players without a personal prior: "zero"; "mean", the
            positional mean of the league's regulars; or "team", the mean of
            the regulars in his position at his club, not counting him.
        personal: Last season's per-90 rate by player name, when testing
            personal priors.
    """
    minutes = before["minutes"]
    observed = (before[stat] / minutes.where(minutes > 0) * FULL_MATCH).fillna(0)
    regular = minutes >= REGULAR_SHARE * minutes.max()
    league = observed[regular].groupby(before.loc[regular, "position"]).mean()

    if fallback == "zero":
        prior = pd.Series(0.0, index=before.index)
    elif fallback == "team":
        prior = _club_means(before, observed, regular).fillna(before["position"].map(league))
    else:
        prior = before["position"].map(league)
    prior = prior.fillna(0.0)

    if personal is not None:
        prior = before["name"].map(personal).fillna(prior)

    weight = minutes / (minutes + k)
    return weight * observed + (1 - weight) * prior


def _club_means(before: pd.DataFrame, observed: pd.Series, regular: pd.Series) -> pd.Series:
    """Mean rate of the other regulars in the same position at the same club."""
    keys = [before["team"], before["position"]]
    total = observed.where(regular, 0).groupby(keys).transform("sum")
    count = regular.astype(int).groupby(keys).transform("sum")
    own = regular.astype(int)
    others = count - own
    return ((total - observed.where(regular, 0)) / others.where(others > 0)).astype(float)


class Trial(NamedTuple):
    """One setting to score: which stat, how much shrinkage, which fallback."""

    stat: str
    k: float
    fallback: str


def error(
    rows: pd.DataFrame,
    trial: Trial,
    *,
    priors: dict[str, pd.DataFrame] | None = None,
    subset: str = "all",
) -> float:
    """Minutes-weighted squared error of the estimate against the rest of the season.

    Args:
        rows: Archive rows, every season.
        trial: The stat, shrinkage minutes, and the prior for players
            without a personal one (see estimate).
        priors: Season to last season's per-90 rates by name (previous_seasons).
            Seasons without one are skipped when given, so every comparison
            runs on the same player-matches.
        subset: "all"; "new" for players with no personal prior; or
            "established" for players with one.
    """
    stat, k, fallback = trial
    total, weights = 0.0, 0.0
    for season, season_rows in rows.groupby("season"):
        if season_rows[stat].fillna(0).sum() == 0:
            continue  # The stat was not recorded that season.
        personal = None
        if priors is not None:
            table = priors.get(str(season))
            if table is None or stat not in table:
                continue
            personal = table[stat].dropna()
        for cutoff in CUTOFFS:
            before, after = split(season_rows, cutoff)
            before = before[before["minutes"] > 0].reset_index(drop=True)
            guess = estimate(before, stat, k, fallback, personal)
            truth = before[["player"]].merge(after, on="player", how="left")
            ok = (truth["minutes"] >= MIN_TRUTH_MINUTES).to_numpy()
            if personal is not None and subset != "all":
                known = before["name"].isin(personal.index).to_numpy()
                ok = ok & (known if subset == "established" else ~known)
            actual = (truth[stat] / truth["minutes"] * 90).to_numpy()
            w = truth["minutes"].to_numpy()
            total += float(np.sum(w[ok] * (guess.to_numpy()[ok] - actual[ok]) ** 2))
            weights += float(np.sum(w[ok]))
    return total / weights if weights else float("nan")


def sweep(rows: pd.DataFrame) -> pd.DataFrame:
    """Error for every stat, k and fallback."""
    records = []
    for rate, stat in STATS.items():
        for fallback in ("zero", "mean"):
            for k in KS:
                records.append(
                    {
                        "rate": rate,
                        "fallback": fallback,
                        "k": k,
                        "mse": error(rows, Trial(stat, k, fallback)),
                    }
                )
    return pd.DataFrame(records)


def previous_seasons(rows: pd.DataFrame, conn: sqlite3.Connection) -> dict[str, pd.DataFrame]:
    """Each season's personal priors: last season's per-90 rates, by player name.

    Names that belong to two players in one season are dropped rather than
    guessed at. Defensive contributions for 2025-26 come from FPL's own
    2024-25 season summaries, since the archive did not record them that year.
    """
    seasons = sorted(rows["season"].unique())
    columns = ["minutes", *STATS.values()]
    out: dict[str, pd.DataFrame] = {}

    for previous, season in itertools.pairwise(seasons):
        last = rows[rows["season"] == previous]
        unique = last.groupby("name")["player"].nunique() == 1
        totals = last[last["name"].isin(unique[unique].index)].groupby("name")[columns].sum()
        totals = totals[totals["minutes"] >= MIN_PRIOR_MINUTES]
        table = pd.DataFrame(
            {stat: totals[stat] / totals["minutes"] * FULL_MATCH for stat in STATS.values()}
        )
        if totals["defensive_contribution"].sum() == 0:
            table = table.drop(columns="defensive_contribution")
        out[str(season)] = table

    summaries = pd.read_sql(
        """
        SELECT p.first_name || ' ' || p.second_name AS name,
               s.minutes, s.defensive_contribution
        FROM player_seasons s JOIN players p ON p.id = s.player_id
        WHERE s.season_name = '2024/25' AND s.minutes >= ?
        """,
        conn,
        params=(MIN_PRIOR_MINUTES,),
    ).drop_duplicates("name", keep=False)
    if "2025-26" in out and not summaries.empty:
        dc = summaries.set_index("name")
        out["2025-26"]["defensive_contribution"] = (
            dc["defensive_contribution"] / dc["minutes"] * FULL_MATCH
        )

    return out


def personal_sweep(rows: pd.DataFrame, priors: dict[str, pd.DataFrame]) -> pd.DataFrame:
    """Error by k with personal priors, for established and new players separately."""
    records = []
    for rate, stat in STATS.items():
        for k in PERSONAL_KS:
            records.append(
                {
                    "rate": rate,
                    "k": k,
                    "established": error(
                        rows, Trial(stat, k, "mean"), priors=priors, subset="established"
                    ),
                    "new_league": error(rows, Trial(stat, k, "mean"), priors=priors, subset="new"),
                    "new_club": error(rows, Trial(stat, k, "team"), priors=priors, subset="new"),
                }
            )
    return pd.DataFrame(records)


def dispersion(rows: pd.DataFrame) -> pd.DataFrame:
    """Variance against mean of per-match defensive contributions, full matches only.

    Poisson has variance equal to its mean. A ratio well above 1 means the
    counts swing more from match to match than the threshold model assumes.
    """
    full = rows[(rows["minutes"] >= FULL_MATCH) & rows["defensive_contribution"].notna()]
    full = full[full["season"] == "2025-26"]
    stats = full.groupby(["player", "position"])["defensive_contribution"].agg(
        ["mean", "var", "size"]
    )
    stats = stats[stats["size"] >= MIN_FULL_MATCHES]
    stats["ratio"] = stats["var"] / stats["mean"]
    return stats.groupby("position")["ratio"].describe()[["count", "25%", "50%", "75%"]]


def threshold_calibration(rows: pd.DataFrame, k: float, poisson: bool = False) -> pd.DataFrame:
    """Predicted chance of clearing the defensive threshold against what happened.

    Defenders only (threshold 10), full matches only, 2025-26. The rate for
    each match comes from the matches before it, shrunk with `k` toward the
    mean of regular defenders so far. The chance itself comes from the
    Scout's own function, or plain Poisson with `poisson=True` for comparison.
    """
    season = rows[(rows["season"] == "2025-26") & (rows["position"] == "DEF")]
    records = []
    for gameweek in range(4, 39):
        before, _ = split(season[season["round"] < gameweek], gameweek - 1)
        before = before[before["minutes"] > 0].reset_index(drop=True)
        if before.empty:
            continue
        rate = estimate(before, "defensive_contribution", k, "mean").set_axis(before["player"])
        now = season[(season["round"] == gameweek) & (season["minutes"] >= FULL_MATCH)]
        now = now[now["player"].isin(rate.index)]
        rates = rate.loc[now["player"]].to_numpy()
        predicted = (
            poisson_at_least(rates, DEFENDER_BAR)
            if poisson
            else defcon_clear_probability(rates, "DEF")
        )
        hit = (now["defensive_contribution"] >= DEFENDER_BAR).to_numpy()
        records.append(pd.DataFrame({"p": predicted, "hit": hit}))
    frame = pd.concat(records)
    frame["bin"] = pd.cut(frame["p"], [0, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 1.0])
    return frame.groupby("bin", observed=True).agg(
        predicted=("p", "mean"), actual=("hit", "mean"), n=("hit", "size")
    )


def main() -> int:
    """Print the sweep, the best k per stat, and the defensive-threshold checks."""
    conn = sqlite3.connect(DB)
    rows = load(conn)

    results = sweep(rows)
    pd.set_option("display.width", 140)

    print("\nError at the current setting (k = 500) by fallback:")
    print(
        results[results["k"] == CURRENT_K]
        .pivot(index="rate", columns="fallback", values="mse")
        .round(5)
    )

    best = results[results["fallback"] == "mean"].loc[lambda f: f.groupby("rate")["mse"].idxmin()]
    at500 = results[(results["fallback"] == "mean") & (results["k"] == CURRENT_K)].set_index(
        "rate"
    )["mse"]
    best = best.assign(
        mse_at_500=best["rate"].map(at500), change=lambda f: f["mse"] / f["mse_at_500"] - 1
    )
    print("\nBest k per stat, positional-mean fallback:")
    print(best[["rate", "k", "mse", "mse_at_500", "change"]].round(5).to_string(index=False))

    print("\nFull curves (positional-mean fallback):")
    print(
        results[results["fallback"] == "mean"]
        .pivot(index="k", columns="rate", values="mse")
        .round(5)
    )

    print("\nDefensive contributions, variance / mean per player (Poisson = 1):")
    print(dispersion(rows).round(2))

    priors = previous_seasons(rows, conn)
    personal = personal_sweep(rows, priors)
    print("\nWith personal priors — established players (own last season as prior):")
    print(personal.pivot(index="k", columns="rate", values="established").round(5))
    print("\nNew players, league positional mean as prior:")
    print(personal.pivot(index="k", columns="rate", values="new_league").round(5))
    print("\nNew players, club positional mean as prior:")
    print(personal.pivot(index="k", columns="rate", values="new_club").round(5))

    dc_k = int(best.loc[best["rate"] == "dc90", "k"].iloc[0])
    print(f"\nDefenders clearing 10 contributions, Poisson (k = {dc_k}):")
    print(threshold_calibration(rows, dc_k, poisson=True).round(3))
    print(f"\n...negative binomial, as the Scout now does it (k = {dc_k}):")
    print(threshold_calibration(rows, dc_k).round(3))
    return 0


if __name__ == "__main__":
    sys.exit(main())
