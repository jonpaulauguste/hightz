"""Does luck actually run out? Testing the luck page's central claim on history.

The page says a player scoring well beyond his chances is likely to stop, and
one scoring well below is owed. That is a prediction, so it can be checked:
cut past seasons into consecutive windows, measure each player's gap between
points and expected points in one window, and see what he scores in the next.

If the gap is pure luck, it should not persist at all, and future scoring
should follow expected points rather than actual points. If it is partly skill
— elite finishers, penalty takers — some of it will carry over. The answer
decides how strongly the page is allowed to word itself.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd

from src.features.luck import player_returns, team_defence, team_matches

# Gameweeks in each window, matching the page's "recent" view.
WINDOW = 6

# Deciles of past gap, for the chart.
BINS = 10

# Minutes a player needs in *both* windows. Fewer, and a per-90 figure from
# one window is too noisy to compare with the next.
PAIR_MIN_MINUTES = 360


@dataclass
class Evidence:
    """What history says about over- and under-performance."""

    seasons: list[str]
    window: int
    pairs: int
    assist_ratio: float
    # Correlation with the next window's points per 90.
    corr_actual: float
    corr_expected: float
    # Correlation of the gap with the next window's gap: 0 is pure luck.
    persistence: float
    # Of a point of gap per 90, how much turns up in the next window, relative
    # to a point of expected points. From a two-variable least-squares fit.
    carry_over: float
    # The same fit's coefficients, with the gap's standard error, so the page
    # can say how sure "no carry-over" is rather than just printing zero.
    xpts_coef: float
    gap_coef: float
    gap_se: float
    deciles: list[dict]
    team_pairs: int
    team_corr_actual: float
    team_corr_expected: float
    team_persistence: float

    def to_dict(self) -> dict:
        """Plain JSON-able form."""
        return asdict(self)


def windows(
    rows: pd.DataFrame, window: int = WINDOW
) -> list[tuple[str, pd.DataFrame, pd.DataFrame]]:
    """Consecutive, non-overlapping (past, next) window pairs within each season.

    Seasons are never bridged: a summer is not a gameweek, and squads change
    across it.
    """
    pairs = []
    for season, season_rows in rows.groupby("season"):
        rounds = sorted(season_rows["round"].unique())
        for start in range(0, len(rounds) - 2 * window + 1, window):
            past = season_rows[season_rows["round"].isin(rounds[start : start + window])]
            future = season_rows[
                season_rows["round"].isin(rounds[start + window : start + 2 * window])
            ]
            pairs.append((str(season), past, future))
    return pairs


def player_pairs(rows: pd.DataFrame, ratio: float, window: int = WINDOW) -> pd.DataFrame:
    """Each player's gap in one window beside his scoring in the next.

    Args:
        rows: Recorded per-player-per-match history (see features.luck.recorded),
            with `season`, `total_points` and the columns player_returns needs.
        ratio: FPL assists per unit of xA.
        window: Gameweeks per window.

    Returns:
        One row per player per window pair, per-90 figures for both windows.
    """
    frames = []
    for season, past, future in windows(rows, window):
        before = player_returns(past, ratio).set_index("player_key")
        before["total"] = past.groupby("player_key")["total_points"].sum()

        after = player_returns(future, ratio).set_index("player_key")
        after["total"] = future.groupby("player_key")["total_points"].sum()

        joined = before.merge(
            after, left_index=True, right_index=True, how="inner", suffixes=("", "_next")
        )
        joined = joined[
            (joined["minutes"] >= PAIR_MIN_MINUTES) & (joined["minutes_next"] >= PAIR_MIN_MINUTES)
        ]

        per90 = pd.DataFrame(
            {
                "season": season,
                "pts90": joined["total"] / joined["minutes"] * 90,
                # Expected total points: everything he actually got, with the
                # attacking returns swapped for what his chances were worth.
                "xpts90": (joined["total"] - joined["gap"]) / joined["minutes"] * 90,
                "gap90": joined["gap"] / joined["minutes"] * 90,
                "pts90_next": joined["total_next"] / joined["minutes_next"] * 90,
                "gap90_next": joined["gap_next"] / joined["minutes_next"] * 90,
            }
        )
        frames.append(per90)

    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def team_pairs(matches: pd.DataFrame, window: int = WINDOW) -> pd.DataFrame:
    """Each team's clean sheets against expectation in one window, and the next.

    Args:
        matches: Output of features.luck.team_matches() with `season`.
        window: Gameweeks per window.
    """
    frames = []
    for season, past, future in windows(matches, window):
        before = team_defence(past).set_index("team")
        after = team_defence(future).set_index("team")
        joined = before.merge(
            after, left_index=True, right_index=True, how="inner", suffixes=("", "_next")
        )
        frames.append(
            pd.DataFrame(
                {
                    "season": season,
                    "cs_rate": joined["clean_sheets"] / joined["played"],
                    "xcs_rate": joined["x_clean_sheets"] / joined["played"],
                    "gap_rate": joined["gap"] / joined["played"],
                    "cs_rate_next": joined["clean_sheets_next"] / joined["played_next"],
                    "gap_rate_next": joined["gap_next"] / joined["played_next"],
                }
            )
        )
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def summarise(
    players: pd.DataFrame, teams: pd.DataFrame, seasons: list[str], ratio: float
) -> Evidence:
    """Reduce the window pairs to the handful of numbers the page quotes."""
    design = np.column_stack([np.ones(len(players)), players["xpts90"], players["gap90"]])
    target = players["pts90_next"].to_numpy()
    coef, *_ = np.linalg.lstsq(design, target, rcond=None)
    residual = target - design @ coef
    dof = len(target) - design.shape[1]
    covariance = (residual @ residual / dof) * np.linalg.inv(design.T @ design)

    binned = players.assign(decile=pd.qcut(players["gap90"], BINS, labels=False, duplicates="drop"))
    deciles = (
        binned.groupby("decile")
        .agg(
            gap90=("gap90", "mean"),
            pts90=("pts90", "mean"),
            xpts90=("xpts90", "mean"),
            pts90_next=("pts90_next", "mean"),
            n=("pts90", "size"),
        )
        .reset_index()
    )

    return Evidence(
        seasons=seasons,
        window=WINDOW,
        pairs=len(players),
        assist_ratio=round(ratio, 3),
        corr_actual=_corr(players["pts90"], players["pts90_next"]),
        corr_expected=_corr(players["xpts90"], players["pts90_next"]),
        persistence=_corr(players["gap90"], players["gap90_next"]),
        carry_over=round(float(coef[2] / coef[1]), 3),
        xpts_coef=round(float(coef[1]), 3),
        gap_coef=round(float(coef[2]), 3),
        gap_se=round(float(np.sqrt(covariance[2, 2])), 3),
        deciles=[_decile_record(row) for row in deciles.to_dict("records")],
        team_pairs=len(teams),
        team_corr_actual=_corr(teams["cs_rate"], teams["cs_rate_next"]),
        team_corr_expected=_corr(teams["xcs_rate"], teams["cs_rate_next"]),
        team_persistence=_corr(teams["gap_rate"], teams["gap_rate_next"]),
    )


def build_evidence(history: pd.DataFrame, ratio: float) -> Evidence:
    """Run the whole test on recorded history.

    Args:
        history: Recorded per-player-per-match rows with `season`, `team` (the
            side at the time), `fixture`, `round` and the scoring columns.
        ratio: FPL assists per unit of xA.
    """
    players = player_pairs(history, ratio)
    teams = team_pairs(team_matches(history))
    return summarise(players, teams, sorted(history["season"].unique()), ratio)


def _decile_record(row: dict) -> dict:
    """Counts as integers, everything else rounded: plain JSON either way."""
    return {
        key: int(value) if key in {"decile", "n"} else round(float(value), 3)
        for key, value in row.items()
    }


def _corr(a: pd.Series, b: pd.Series) -> float:
    return round(float(np.corrcoef(a, b)[0, 1]), 3)
