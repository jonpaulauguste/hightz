"""Experiment 9: the minutes model in the Scout, against the heuristic it would replace.

    python -m scripts.minutes_in_scout                       # 2024-25 and 2025-26
    python -m scripts.minutes_in_scout --season 2025-26
    python -m scripts.minutes_in_scout --refit 2             # refit more often

The Scout's chance of playing an hour comes from a heuristic
(src.features.scout.playing_time): this season's starts and minutes, shrunk
toward last season's. The minutes model (src.models.minutes) is a trained
classifier validated in Experiment 1. This asks whether swapping one for the
other is worth it, two ways, walk-forward through each test season:

1. **The probabilities.** Brier score and log loss of P(60+ minutes) for every
   player-match, against what happened.
2. **The shortlist.** The Scout's twenty-player back-test (Experiment 2), run
   once with the heuristic and once with the model's P(60+) and P(plays).

The model is refitted every `--refit` gameweeks on everything strictly before
the gameweek being scored, past seasons included; between refits the last fit
is reused, which only ever makes it staler, never leakier.

Needs the archive: python -m scripts.import_history
"""

from __future__ import annotations

import argparse
import logging
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

from scripts.scout import ARCHIVE_QUERY
from src.features.build import build_history_table, feature_columns
from src.features.scout import player_rates, playing_time
from src.models.minutes import CLASS_NAMES, FULL, FULL_MINUTES, OUT, MinutesModel
from src.models.scout_eval import MIN_HISTORY, backtest

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"

SEASONS = ("2024-25", "2025-26")
# Fewest rows a calibration cell needs before it is printed.
MIN_CELL = 50
EPS = 1e-6


def model_estimates(table: pd.DataFrame, season: str, refit: int) -> dict[int, pd.DataFrame]:
    """P(60+) and P(plays) per player-match for each gameweek of a season.

    Args:
        table: build_history_table() over every season.
        season: The season to score.
        refit: Gameweeks between refits.

    Returns:
        Gameweek -> rows with `player_key`, `fixture`, `p60`, `p_play`.
    """
    features = feature_columns(table)
    rows = table[table["season"] == season]
    out: dict[int, pd.DataFrame] = {}
    model: MinutesModel | None = None
    fitted_at = -(10**9)

    for gameweek in sorted(rows["round"].dropna().unique()):
        if gameweek <= MIN_HISTORY:
            continue
        test = rows[rows["round"] == gameweek]
        period = int(test["period"].iloc[0])
        if model is None or gameweek - fitted_at >= refit:
            model = MinutesModel(features).fit(table[table["period"] < period])
            fitted_at = gameweek
            logging.info(
                "%s GW%d: fitted on %d rows", season, gameweek, (table["period"] < period).sum()
            )
        proba = model.predict_proba(test)
        out[int(gameweek)] = pd.DataFrame(
            {
                "player_key": (test["player_id"] % 100_000).to_numpy(),
                "fixture": test["fixture"].to_numpy() if "fixture" in test else np.nan,
                "p60": proba[CLASS_NAMES[FULL]].to_numpy(),
                "p_play": 1.0 - proba[CLASS_NAMES[OUT]].to_numpy(),
            }
        )
    return out


def heuristic_estimates(
    archive: pd.DataFrame, season: str, rounds: list[int]
) -> dict[int, pd.DataFrame]:
    """The Scout's own P(60+) and P(plays), as its back-test computes them."""
    rows = archive[archive["season"] == season]
    out: dict[int, pd.DataFrame] = {}
    for gameweek in rounds:
        played = rows[rows["round"] < gameweek]
        team_matches = played.groupby("team")["fixture"].nunique()
        rates = playing_time(player_rates(played), team_matches)
        out[gameweek] = rates[["player_key", "p60", "p_play"]]
    return out


def score(name: str, p60: np.ndarray, outcome: np.ndarray) -> str:
    """One line of probability metrics for P(60+)."""
    p = np.clip(p60, EPS, 1 - EPS)
    brier = float(((p - outcome) ** 2).mean())
    log_loss = float(-(outcome * np.log(p) + (1 - outcome) * np.log(1 - p)).mean())
    return f"  {name:<22} Brier {brier:.4f}   log loss {log_loss:.4f}   n {len(outcome):,}"


def calibration(p60: np.ndarray, outcome: np.ndarray) -> str:
    """Predicted against observed, in tenths."""
    bins = np.clip((p60 * 10).astype(int), 0, 9)
    cells = []
    for b in range(10):
        mask = bins == b
        if mask.sum() >= MIN_CELL:
            cells.append(f"{(b + 0.5) / 10:.2f}→{outcome[mask].mean():.2f}")
    return "    " + "  ".join(cells)


def main() -> int:
    """Run the comparison. Returns a process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--season", action="append", choices=SEASONS)
    parser.add_argument("--refit", type=int, default=4, help="gameweeks between refits (default 4)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH}: run the ingestion pipeline first.")
    with sqlite3.connect(DB_PATH) as conn:
        table = build_history_table(conn)
        archive = pd.read_sql(ARCHIVE_QUERY, conn)
    if table.empty or archive.empty:
        raise SystemExit("No archive: python -m scripts.import_history")

    for season in args.season or SEASONS:
        model = model_estimates(table, season, args.refit)
        heuristic = heuristic_estimates(archive, season, sorted(model))

        # Probabilities, per player-match. The heuristic is per player, so a
        # double gameweek gives both matches the same figure, as the Scout does.
        outcomes = archive[archive["season"] == season][
            ["player_key", "round", "fixture", "minutes"]
        ]
        joined = []
        for gameweek, estimates in model.items():
            rows = outcomes[outcomes["round"] == gameweek].merge(
                estimates, on=["player_key", "fixture"], how="inner"
            )
            rows = rows.merge(
                heuristic[gameweek].rename(columns={"p60": "h60", "p_play": "hplay"}),
                on="player_key",
                how="left",
            )
            rows["round"] = gameweek
            joined.append(rows)
        both = pd.concat(joined, ignore_index=True).dropna(subset=["h60"])
        full = (both["minutes"] >= FULL_MINUTES).to_numpy(dtype=float)

        print(f"\n{'=' * 80}\n{season}: P(60+ minutes), GW{MIN_HISTORY + 1} onward\n{'=' * 80}")
        print(score("heuristic (Scout now)", both["h60"].to_numpy(), full))
        print(score("minutes model", both["p60"].to_numpy(), full))
        print(score("average of the two", (both["p60"] + both["h60"]).to_numpy() / 2, full))
        print("  calibration, heuristic:")
        print(calibration(both["h60"].to_numpy(), full))
        print("  calibration, model:")
        print(calibration(both["p60"].to_numpy(), full))

        # The shortlist. Doubles are averaged to one figure per player, as the
        # heuristic gives.
        per_player = {
            gw: est.groupby("player_key", as_index=False)[["p60", "p_play"]].mean()
            for gw, est in model.items()
        }
        base = backtest(archive, season)
        swapped = backtest(archive, season, minutes_by_round=per_player)
        swapped.name = f"{season} model"
        print("\n  Scout shortlist, mean points per pick per gameweek")
        print("  " + base.summary())
        print("  " + swapped.summary())

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
