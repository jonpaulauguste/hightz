"""How much a fixture moves managers' decision to start a player.

The ownership page projects next gameweek's effective ownership from who
managers picked last gameweek. Picks depend on the fixture: Groß was owned by
three-quarters of the top 10k in Gameweek 5 but picked to start by under a
quarter, away at Arsenal. Carrying that start rate into a kinder fixture
undercounts him.

This estimates the effect from one gameweek's sample, across players: among
owners of fit players, the log-odds of starting him, against his fixture's
difficulty rating (FPL's, because it is what managers look at), controlling
for position and price as a stand-in for how good he is. Weighted least
squares on empirical logits, with a standard error clustered by fixture —
players in the same match share its difficulty, so they are not independent
evidence, and one gameweek only has ten matches.

That is a cross-section, and weaker evidence than following the same player
from week to week. Once two consecutive gameweeks are sampled, comparing each
player's start rate across them is the better test (model-log Experiment 8).

Run: python -m scripts.eo_fixture_effect
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

EXPORTS = Path(__file__).resolve().parents[1] / "data" / "exports"

# Fit enough that owners' choice was about the fixture, not his fitness.
FIT = 100.0
# Owned by enough of a band that the start rate is measured, not a handful.
MIN_OWNED = 5.0
POSITIONS = ("DEF", "MID", "FWD")  # a keeper's start is his backup's bench


def load() -> pd.DataFrame:
    """One row per band and fit, owned outfield player, with his fixture."""
    eo = json.loads((EXPORTS / "eo.json").read_text())
    players = pd.DataFrame(json.loads((EXPORTS / "players.json").read_text()))
    fixtures = pd.DataFrame(json.loads((EXPORTS / "fixtures.json").read_text()))
    gameweek = eo["gameweek"]

    week = fixtures[fixtures["event"] == gameweek]
    sides = pd.concat(
        [
            week.assign(team=week["home"], fdr=week["team_h_difficulty"]),
            week.assign(team=week["away"], fdr=week["team_a_difficulty"]),
        ]
    )
    per_team = sides.groupby("team").agg(
        fdr=("fdr", "mean"), matches=("id", "size"), match=("id", "first")
    )

    rows = []
    for band in eo["bands"]:
        for p in band["players"]:
            if "selected" not in p:
                raise SystemExit("eo.json predates picked-to-start figures; resample first.")
            rows.append({"band": band["key"], "sampled": band["sampled"], **p})
    frame = pd.DataFrame(rows).merge(
        players[["id", "position", "price", "team"]], on="id", how="left"
    )
    frame = frame.merge(per_team, left_on="team", right_index=True, how="inner")
    return frame[
        (frame["chanceAtDeadline"] >= FIT)
        & (frame["owned"] >= MIN_OWNED)
        & frame["position"].isin(POSITIONS)
        & (frame["matches"] == 1)
    ].reset_index(drop=True)


def fit(frame: pd.DataFrame) -> dict[str, float]:
    """Weighted least squares on empirical logits, fixture-clustered errors.

    Returns:
        The fixture-difficulty coefficient (change in log-odds of being
        started per step of difficulty), its clustered standard error, and
        the number of player-bands and matches behind it.
    """
    owners = frame["owned"] / 100 * frame["sampled"]
    starters = frame["selected"] / 100 * frame["sampled"]
    rate = (starters + 0.5) / (owners + 1)
    y = np.log(rate / (1 - rate)).to_numpy()
    weight = (owners * rate * (1 - rate)).to_numpy()

    design = pd.get_dummies(frame["position"], dtype=float)
    design["log_price"] = np.log(frame["price"])
    design["fdr"] = frame["fdr"]
    for band in sorted(frame["band"].unique())[1:]:
        design[f"band_{band}"] = (frame["band"] == band).astype(float)
    x = design.to_numpy()

    xw = x * weight[:, None]
    bread = np.linalg.inv(x.T @ xw)
    beta = bread @ (xw.T @ y)
    residual = y - x @ beta

    # Sandwich estimator, summing scores within each match.
    meat = np.zeros_like(bread)
    for _, idx in frame.groupby("match").indices.items():
        score = (x[idx] * (weight[idx] * residual[idx])[:, None]).sum(axis=0)
        meat += np.outer(score, score)
    clusters = frame["match"].nunique()
    covariance = bread @ meat @ bread * clusters / max(clusters - 1, 1)

    k = list(design.columns).index("fdr")
    return {
        "fdr": float(beta[k]),
        "se": float(np.sqrt(covariance[k, k])),
        "rows": len(frame),
        "matches": clusters,
        "log_price": float(beta[list(design.columns).index("log_price")]),
    }


def main() -> int:
    """Print the estimate and what it means for a typical player."""
    frame = load()
    result = fit(frame)
    b, se = result["fdr"], result["se"]
    print(
        f"\nFixture difficulty, per step: {b:+.3f} log-odds of being started "
        f"(clustered SE {se:.3f}; 95% CI {b - 1.96 * se:+.2f} to {b + 1.96 * se:+.2f})"
    )
    print(f"  from {result['rows']} player-bands across {result['matches']} matches")
    for start in (0.3, 0.6, 0.9):
        logit = np.log(start / (1 - start))
        moved = 1 / (1 + np.exp(-(logit - 2 * b)))
        print(f"  a player started by {start:.0%} of owners, two steps easier: {moved:.0%}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
