"""Does the scout actually pick better players?

A projection can correlate nicely with reality and still be useless, because
nobody transfers in the whole league — they transfer in one player. So the
metric here is the one the feature is actually judged on: **if the scout names
twenty players, what do those twenty go on to score?**

Measured against the two things a manager would otherwise do:

- **Total points so far.** Buy whoever is top of the table. Strong, and the
  reason it is strong is that it captures both form and playing time in one
  number.
- **Ownership.** Buy whoever everyone else owns. The crowd is not stupid, and
  a differential is only worth having if it beats this.

Every gameweek is projected using only what was knowable before it, and every
player who did not feature scores zero — a pick who sits on the bench is a bad
pick, and the evaluation says so rather than quietly dropping them.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from src.features.scout import attach_context, opponents, player_rates, playing_time
from src.features.teams import match_totals, team_strength
from src.models.scout import Context, expected_points

logger = logging.getLogger(__name__)

# Gameweeks of history before the scout is asked for an opinion. Below this
# there is no team form to speak of and the exercise measures the prior.
MIN_HISTORY = 5

# How many players the scout is imagined to recommend.
SHORTLIST = 20

# Fewer than two points is not a correlation.
MIN_FOR_CORRELATION = 2


@dataclass
class ScoutResult:
    """What the shortlist scored, against what the alternatives scored."""

    name: str
    gameweeks: int = 0
    picked: float = 0.0
    by_total_points: float = 0.0
    by_ownership: float = 0.0
    everyone: float = 0.0
    correlation: float = 0.0
    per_gameweek: list[dict] = field(default_factory=list)

    def summary(self) -> str:
        """One-line report."""
        return (
            f"{self.name:<18} scout {self.picked:5.2f}  "
            f"total-points {self.by_total_points:5.2f}  "
            f"ownership {self.by_ownership:5.2f}  "
            f"league {self.everyone:5.2f}  "
            f"rho {self.correlation:5.3f}  GWs {self.gameweeks}"
        )


def project_gameweek(
    played: pd.DataFrame, upcoming: pd.DataFrame, minutes: pd.DataFrame | None = None
) -> pd.DataFrame:
    """Project one gameweek from the matches before it.

    Args:
        played: Every match earlier than the one being projected.
        upcoming: The rows of the gameweek being projected, used only for who
            is playing whom — never for their outcomes.
        minutes: Optional `p60` and `p_play` per `player_key`, replacing the
            heuristic playing_time() for the players it covers. Players it
            does not cover keep the heuristic.

    Returns:
        One row per player with `xp`.
    """
    totals = match_totals(played)
    if totals.empty:
        return pd.DataFrame()

    team_matches = played.groupby("team")["fixture"].nunique()
    rates = playing_time(player_rates(played), team_matches)
    if minutes is not None and not minutes.empty:
        rates = override_minutes(rates, minutes)
    strength = team_strength(totals).drop(columns=["season"], errors="ignore")

    fixtures = (
        opponents(upcoming)
        .merge(
            upcoming[["fixture", "team", "was_home", "round"]].drop_duplicates(),
            on=["fixture", "team"],
            how="left",
        )
        .rename(columns={"was_home": "is_home"})
    )
    fixtures = fixtures[["team", "opponent", "is_home", "round"]].dropna(subset=["is_home"])

    frame = attach_context(fixtures, rates, strength)
    if frame.empty:
        return frame

    return expected_points(frame, Context.from_totals(totals))


def override_minutes(rates: pd.DataFrame, minutes: pd.DataFrame) -> pd.DataFrame:
    """Replace the heuristic playing time with another estimate where it has one.

    Args:
        rates: Output of playing_time(), with `player_key`, `p60`, `p_play`.
        minutes: `player_key`, `p60`, `p_play`. Players missing from it, and
            missing values, keep the heuristic.

    Returns:
        A copy of `rates` with the two columns replaced.
    """
    frame = rates.copy()
    lookup = minutes.drop_duplicates("player_key").set_index("player_key")
    for column in ("p60", "p_play"):
        replacement = frame["player_key"].map(lookup[column])
        frame[column] = replacement.fillna(frame[column]).clip(0.0, 1.0)
    # Starting implies playing; keep the pair coherent whichever source won.
    frame["p_play"] = np.maximum(frame["p_play"], frame["p60"])
    return frame


def backtest(
    rows: pd.DataFrame,
    season: str,
    shortlist: int = SHORTLIST,
    minutes_by_round: dict[int, pd.DataFrame] | None = None,
) -> ScoutResult:
    """Run the scout across one season, a gameweek at a time.

    Args:
        rows: Archive rows for one or more seasons, canonical shape.
        season: The season to evaluate.
        shortlist: How many players the scout names each week.
        minutes_by_round: Optional playing-time estimates per gameweek (see
            project_gameweek), to compare against the heuristic.

    Returns:
        Mean actual points of the shortlist, and of each alternative.
    """
    season_rows = rows[rows["season"] == season]
    result = ScoutResult(name=season)

    if season_rows.empty:
        return result

    picked, totals_baseline, owned_baseline, everyone = [], [], [], []
    projected_all, actual_all = [], []

    for gameweek in sorted(season_rows["round"].dropna().unique()):
        played = season_rows[season_rows["round"] < gameweek]
        if played["round"].nunique() < MIN_HISTORY:
            continue

        upcoming = season_rows[season_rows["round"] == gameweek]
        override = (minutes_by_round or {}).get(int(gameweek))
        projection = project_gameweek(played, upcoming, override)
        if projection.empty:
            continue

        # What each player actually scored. A double gameweek is summed, which
        # is what a manager receives.
        actual = upcoming.groupby("player_key")["total_points"].sum()

        scored = projection.groupby("player_key")["xp"].sum().to_frame("xp")
        scored["actual"] = scored.index.map(actual).fillna(0)

        history = played.groupby("player_key").agg(
            season_points=("total_points", "sum"),
            selected=("selected", "last"),
        )
        scored = scored.join(history, how="left")

        picked.append(scored.nlargest(shortlist, "xp")["actual"].mean())
        totals_baseline.append(scored.nlargest(shortlist, "season_points")["actual"].mean())
        owned_baseline.append(scored.nlargest(shortlist, "selected")["actual"].mean())
        everyone.append(scored["actual"].mean())

        projected_all.append(scored["xp"].to_numpy())
        actual_all.append(scored["actual"].to_numpy())

        result.per_gameweek.append(
            {"round": int(gameweek), "scout": picked[-1], "total_points": totals_baseline[-1]}
        )

    if not picked:
        return result

    result.gameweeks = len(picked)
    result.picked = float(np.mean(picked))
    result.by_total_points = float(np.mean(totals_baseline))
    result.by_ownership = float(np.mean(owned_baseline))
    result.everyone = float(np.mean(everyone))
    result.correlation = _spearman(np.concatenate(projected_all), np.concatenate(actual_all))

    return result


def _spearman(projected: np.ndarray, actual: np.ndarray) -> float:
    """Rank correlation, without pulling in scipy for one function."""
    if len(projected) < MIN_FOR_CORRELATION:
        return float("nan")

    ranked_projection = pd.Series(projected).rank().to_numpy()
    ranked_actual = pd.Series(actual).rank().to_numpy()

    return float(np.corrcoef(ranked_projection, ranked_actual)[0, 1])


def score_gameweek(
    xp: pd.Series,
    actual: pd.Series,
    rankings: dict[str, pd.Series],
    shortlist: int = SHORTLIST,
) -> dict[str, float]:
    """What each way of picking a shortlist actually scored in one gameweek.

    Args:
        xp: Projected points per player for the gameweek, indexed by player.
            Defines the pool — every player the scout could have named.
        actual: Points each player scored. Anyone in the pool but missing here
            did not feature and scores zero, as a manager's pick would.
        rankings: Alternative ways to pick, each a score per player where
            higher means picked first. An empty ranking scores NaN rather than
            pretending to be a baseline.
        shortlist: How many players each method names.

    Returns:
        Mean actual points of the scout's shortlist (`scout`), of each ranking's
        (by name), and of the whole pool (`league`); what the scout projected
        its shortlist to score (`scout_xp`); and the rank correlation between
        projection and outcome across the pool (`rho`).
    """
    outcome = actual.reindex(xp.index).fillna(0.0)
    picked = xp.nlargest(shortlist).index

    result = {
        "scout": float(outcome.loc[picked].mean()),
        "scout_xp": float(xp.loc[picked].mean()),
        "league": float(outcome.mean()),
        "rho": _spearman(xp.to_numpy(), outcome.to_numpy()),
    }

    for name, ranking in rankings.items():
        in_pool = ranking.reindex(xp.index).dropna()
        result[name] = (
            float(outcome.loc[in_pool.nlargest(shortlist).index].mean())
            if not in_pool.empty
            else float("nan")
        )

    return result
