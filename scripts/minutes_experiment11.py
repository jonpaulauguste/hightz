"""Experiment 11: does context beyond a player's own minutes sharpen P(60+)?

    python -m scripts.minutes_experiment11                 # everything
    python -m scripts.minutes_experiment11 --skip-grid     # features only
    python -m scripts.minutes_experiment11 --refit 8       # faster, staler

Walk-forward through 2024-25 and 2025-26 from gameweek 6, exactly as in
Experiment 9: the model is refitted every `--refit` gameweeks on everything
strictly before the gameweek scored, past seasons included.

Three questions:

1. **Features.** The shipped set, then each group from
   src.features.minutes_context added alone, then all of them. Brier and log
   loss of P(60+); the difference to the shipped set gets a 95% interval from
   a bootstrap that resamples whole gameweeks, since one manager's team sheet
   moves many rows at once.
2. **Importance.** Permutation importance on the best set: fit on everything
   before 2025-26, shuffle one column at a time in 2025-26, and measure how
   much the Brier score worsens.
3. **Tuning.** A small grid over learning rate, leaf count and L2, on the best
   feature set and the same folds.

Needs the archive: python -m scripts.import_history
"""

from __future__ import annotations

import argparse
import itertools
import logging
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

from src.features.build import build_history_table, feature_columns
from src.features.minutes_context import CONTEXT_GROUPS, add_context_features
from src.models.minutes import CLASS_NAMES, FULL, FULL_MINUTES, HYPERPARAMETERS, MinutesModel
from src.models.scout_eval import MIN_HISTORY

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"

SEASONS = ("2024-25", "2025-26")
BOOTSTRAP = 1000
EPS = 1e-6
GRID = {
    "learning_rate": (0.03, 0.06, 0.1),
    "max_leaf_nodes": (15, 31, 63),
    "l2_regularization": (0.0, 1.0),
}


def walk_forward(
    table: pd.DataFrame, features: list[str], refit: int, params: dict | None = None
) -> pd.DataFrame:
    """P(60+) for every scored player-match, with what happened.

    Args:
        table: The modelling table, every season.
        features: Columns to train on.
        refit: Gameweeks between refits.
        params: Booster overrides.

    Returns:
        `season`, `round`, `p60` and `full` (1 if he played 60+).
    """
    out = []
    for season in SEASONS:
        rows = table[table["season"] == season]
        model: MinutesModel | None = None
        fitted_at = -(10**9)
        for gameweek in sorted(rows["round"].dropna().unique()):
            if gameweek <= MIN_HISTORY:
                continue
            test = rows[rows["round"] == gameweek]
            period = int(test["period"].iloc[0])
            if model is None or gameweek - fitted_at >= refit:
                model = MinutesModel(features, params=params).fit(table[table["period"] < period])
                fitted_at = gameweek
            p60 = model.predict_proba(test)[CLASS_NAMES[FULL]].to_numpy()
            out.append(
                pd.DataFrame(
                    {
                        "season": season,
                        "round": int(gameweek),
                        "p60": np.clip(p60, EPS, 1 - EPS),
                        "full": (test["minutes"] >= FULL_MINUTES).astype(int).to_numpy(),
                    }
                )
            )
    return pd.concat(out, ignore_index=True)


def brier(scored: pd.DataFrame) -> float:
    """Mean squared error of P(60+)."""
    return float(np.mean((scored["p60"] - scored["full"]) ** 2))


def log_loss(scored: pd.DataFrame) -> float:
    """Binary log loss of P(60+)."""
    p, y = scored["p60"].to_numpy(), scored["full"].to_numpy()
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def bootstrap_difference(
    base: pd.DataFrame, other: pd.DataFrame, reps: int = BOOTSTRAP, seed: int = 0
) -> tuple[float, float, float]:
    """Brier(other) - Brier(base), with a 95% interval over resampled gameweeks.

    Args:
        base: walk_forward() output for the reference set.
        other: The same rows, scored by the candidate.
        reps: Bootstrap resamples.
        seed: For a reproducible interval.

    Returns:
        (difference, low, high). Negative is better.
    """
    squared = pd.DataFrame(
        {
            "gw": base["season"] + ":" + base["round"].astype(str),
            "d": (other["p60"] - other["full"]) ** 2 - (base["p60"] - base["full"]) ** 2,
        }
    )
    per_gw = squared.groupby("gw")["d"].agg(["sum", "size"])
    sums, sizes = per_gw["sum"].to_numpy(), per_gw["size"].to_numpy()
    rng = np.random.default_rng(seed)
    draws = rng.integers(0, len(sums), size=(reps, len(sums)))
    stats = sums[draws].sum(axis=1) / sizes[draws].sum(axis=1)
    low, high = np.percentile(stats, [2.5, 97.5])
    return float(squared["d"].mean()), float(low), float(high)


def permutation_importance(table: pd.DataFrame, features: list[str], seed: int = 0) -> pd.DataFrame:
    """How much shuffling each column worsens Brier on 2025-26.

    Fits once on every season before 2025-26.
    """
    train = table[table["season"] < SEASONS[-1]]
    test = table[(table["season"] == SEASONS[-1]) & (table["round"] > MIN_HISTORY)]
    model = MinutesModel(features).fit(train)
    full = (test["minutes"] >= FULL_MINUTES).astype(int).to_numpy()

    def score(frame: pd.DataFrame) -> float:
        p = model.predict_proba(frame)[CLASS_NAMES[FULL]].to_numpy()
        return float(np.mean((p - full) ** 2))

    reference = score(test)
    rng = np.random.default_rng(seed)
    rows = []
    for column in model.fitted_features_:
        shuffled = test.copy()
        shuffled[column] = rng.permutation(shuffled[column].to_numpy())
        rows.append({"feature": column, "brier_increase": score(shuffled) - reference})
    return pd.DataFrame(rows).sort_values("brier_increase", ascending=False)


def main() -> None:
    """Run the experiment and print the tables for the model log."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--refit", type=int, default=4)
    parser.add_argument("--skip-grid", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.WARNING)

    with sqlite3.connect(DB_PATH) as conn:
        table = add_context_features(build_history_table(conn))
    base = feature_columns(table)

    print(f"Shipped set: {len(base)} features. Refit every {args.refit} gameweeks.\n")
    results: dict[str, pd.DataFrame] = {
        "shipped (Experiment 9)": walk_forward(table, base, args.refit)
    }
    for name, columns in CONTEXT_GROUPS.items():
        results[f"+ {name}"] = walk_forward(table, base + columns, args.refit)
    everything = base + [c for columns in CONTEXT_GROUPS.values() for c in columns]
    results["+ all context"] = walk_forward(table, everything, args.refit)

    reference = results["shipped (Experiment 9)"]
    print("| Features | Brier P(60+) | log loss | Δ Brier vs shipped (95% CI) |")
    print("|---|---|---|---|")
    best_name, best_brier = "shipped (Experiment 9)", brier(reference)
    for name, scored in results.items():
        diff, low, high = bootstrap_difference(reference, scored)
        ci = "—" if scored is reference else f"{diff:+.5f} ({low:+.5f} to {high:+.5f})"
        print(f"| {name} | {brier(scored):.4f} | {log_loss(scored):.4f} | {ci} |")
        if brier(scored) < best_brier and high < 0:
            best_name, best_brier = name, brier(scored)
    print(f"\nRows scored: {len(reference):,}. Best that clears the noise: {best_name}.\n")

    if best_name == "shipped (Experiment 9)":
        best = base
    elif best_name == "+ all context":
        best = everything
    else:
        best = base + CONTEXT_GROUPS[best_name.removeprefix("+ ")]

    print("Permutation importance (2025-26, fitted on earlier seasons), top 15:\n")
    importance = permutation_importance(table, best)
    print("| Feature | Brier increase when shuffled |")
    print("|---|---|")
    for row in importance.head(15).itertuples():
        print(f"| {row.feature} | {row.brier_increase:+.5f} |")

    if args.skip_grid:
        return
    print("\nTuning, on the best feature set:\n")
    tuned = walk_forward(table, best, args.refit)
    print("| learning rate | leaves | L2 | Brier | Δ vs current settings (95% CI) |")
    print("|---|---|---|---|---|")
    for rate, leaves, l2 in itertools.product(*GRID.values()):
        params = {"learning_rate": rate, "max_leaf_nodes": leaves, "l2_regularization": l2}
        same = all(HYPERPARAMETERS[k] == v for k, v in params.items())
        scored = tuned if same else walk_forward(table, best, args.refit, params)
        diff, low, high = bootstrap_difference(tuned, scored)
        ci = "current" if same else f"{diff:+.5f} ({low:+.5f} to {high:+.5f})"
        print(f"| {rate} | {leaves} | {l2} | {brier(scored):.4f} | {ci} |")


if __name__ == "__main__":
    main()
