"""Phase 2 exploratory analysis of past-season FPL data.

Run with:
    python scripts/run_eda.py

Writes charts to outputs/eda/ and prints findings to stdout. Everything here
reads from data/fpl.db — run the ingestion pipeline first.

The questions this answers, in order:
    1. How trustworthy is this dataset? (survivorship bias, xG availability)
    2. Which stats actually correlate with points?
    3. Do positions score differently enough to need separate models?
    4. Does last season predict next season? (the honest baseline)
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

import matplotlib
import pandas as pd

matplotlib.use("Agg")  # No display in a script or CI runner.
import matplotlib.pyplot as plt

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
OUTPUT_DIR = PROJECT_ROOT / "outputs" / "eda"

# FPL began publishing expected-goals data in 2022/23. Anything earlier has
# zeros, which would silently poison any model trained across the boundary.
FIRST_XG_SEASON = "2022/23"

# Minutes thresholds used to separate real contributors from squad filler.
# 900 minutes is ten full matches; 1800 is a regular starter over a season.
MIN_MINUTES_CONTRIBUTOR = 900
MIN_MINUTES_STARTER = 1800


def load(conn: sqlite3.Connection) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Load past-season rows joined to current player metadata.

    Args:
        conn: Open connection to fpl.db.

    Returns:
        (seasons, players) — season rows carry position and team from the
        current players snapshot, since history_past does not include them.
    """
    seasons = pd.read_sql(
        """
        SELECT s.*, p.web_name, p.position, p.team_id, t.short_name AS team
        FROM player_seasons s
        JOIN players p ON p.id = s.player_id
        LEFT JOIN teams t ON t.id = p.team_id
        """,
        conn,
    )
    players = pd.read_sql(
        "SELECT p.*, t.short_name AS team FROM players p LEFT JOIN teams t ON t.id = p.team_id",
        conn,
    )
    return seasons, players


def section(title: str) -> None:
    """Print a section heading."""
    print(f"\n{'=' * 72}\n{title}\n{'=' * 72}")


def survivorship_check(seasons: pd.DataFrame) -> None:
    """Quantify how badly older seasons are biased.

    history_past only exists for players *currently* in the game, so a 2015/16
    row describes someone still playing a decade later. The bias is not toward
    elite performance — it is toward *early-career* seasons, because a player
    who is a veteran now was a teenager then, with few minutes and few points.
    """
    section("1. Can this data be trusted? Survivorship bias")

    counts = seasons.groupby("season_name").agg(
        players=("player_id", "size"),
        mean_points=("total_points", "mean"),
        mean_minutes=("minutes", "mean"),
    )
    print(counts.round(1).to_string())

    r = counts["players"].corr(counts["mean_points"])
    print(f"\ncorr(sample size, mean points) across seasons: r = {r:.3f}")
    print(
        "\nOnly players in the CURRENT game have history_past rows, so sample size\n"
        "collapses going back: 461 rows for 2025/26, 28 for 2015/16, 1 for 2006/07.\n"
        "\nThe bias is the opposite of what you might expect. Mean points *falls* as you\n"
        "go back, because a player still active today was a teenager in 2015/16 —\n"
        "barely playing. These are early-career seasons, not elite-survivor seasons.\n"
        "Mean minutes tells the same story.\n"
        "\nPractical rule: anything before roughly 2019/20 is too small and too biased\n"
        "to train on. This dataset is 4-6 usable seasons, not 20."
    )

    fig, ax = plt.subplots(1, 2, figsize=(12, 4))
    counts["players"].plot(kind="bar", ax=ax[0], color="#3b0764")
    ax[0].set_title("Players with data per season\n(collapses going back = survivorship)")
    ax[0].set_ylabel("players")
    counts["mean_points"].plot(kind="bar", ax=ax[1], color="#16a34a")
    ax[1].set_title("Mean points per season\n(falls going back = early-career bias)")
    ax[1].set_ylabel("mean total_points")
    for a in ax:
        a.tick_params(axis="x", labelsize=7)
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "01-survivorship-bias.png", dpi=120)
    plt.close(fig)


def xg_availability(seasons: pd.DataFrame) -> pd.DataFrame:
    """Find which seasons actually have expected-goals data.

    Returns:
        The subset of seasons safe to use xG features on.
    """
    section("2. When does xG data actually start?")

    by_season = seasons.groupby("season_name").agg(
        rows=("player_id", "size"),
        pct_xg_zero=("expected_goals", lambda s: (s == 0).mean() * 100),
    )
    print(by_season.tail(8).round(1).to_string())

    usable = seasons[seasons["season_name"] >= FIRST_XG_SEASON]
    print(
        f"\nxG is all-zero before {FIRST_XG_SEASON} — FPL did not publish it. Those zeros\n"
        f"are missing data wearing a disguise. Usable xG rows: {len(usable):,} of {len(seasons):,}."
    )
    return usable


def correlations(seasons: pd.DataFrame) -> None:
    """Rank which season-level stats correlate with total points."""
    section("3. Which stats correlate with points?")

    features = [
        "minutes",
        "starts",
        "goals_scored",
        "assists",
        "clean_sheets",
        "bonus",
        "bps",
        "influence",
        "creativity",
        "threat",
        "ict_index",
        "expected_goals",
        "expected_assists",
        "expected_goal_involvements",
        "defensive_contribution",
        "tackles",
        "recoveries",
    ]
    features = [f for f in features if f in seasons.columns]

    corr = seasons[[*features, "total_points"]].corr()["total_points"].drop("total_points")
    corr = corr.sort_values(ascending=False)
    print(corr.round(3).to_string())

    print(
        "\nRead this carefully: bps and ict_index correlate near-perfectly because they\n"
        "are DERIVED from the same events that award points. They are not predictive\n"
        "features — using them to predict the same season's points is target leakage.\n"
        "What matters for forecasting is whether these predict the NEXT season (below)."
    )

    fig, ax = plt.subplots(figsize=(8, 6))
    corr.plot(kind="barh", ax=ax, color="#3b0764")
    ax.set_title("Correlation with season total_points")
    ax.set_xlabel("Pearson r")
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "02-correlations.png", dpi=120)
    plt.close(fig)


def by_position(seasons: pd.DataFrame) -> None:
    """Compare how the four positions score."""
    section("4. Do positions need separate models?")

    recent = seasons[seasons["season_name"] == "2025/26"]
    stats = (
        recent.groupby("position")
        .agg(
            players=("player_id", "size"),
            mean_points=("total_points", "mean"),
            median_points=("total_points", "median"),
            max_points=("total_points", "max"),
            mean_minutes=("minutes", "mean"),
        )
        .round(1)
    )
    print(stats.to_string())

    played = recent[recent["minutes"] > MIN_MINUTES_CONTRIBUTOR]
    print("\nAmong players with >900 minutes, points per 90:")
    per_90 = played["total_points"] / (played["minutes"] / 90)
    pp90 = per_90.groupby(played["position"]).describe()
    print(pp90[["count", "mean", "50%", "max"]].round(2).to_string())

    fig, ax = plt.subplots(figsize=(8, 5))
    order = ["GKP", "DEF", "MID", "FWD"]
    present = [p for p in order if p in played["position"].values]
    data = [played.loc[played["position"] == p, "total_points"] for p in present]
    ax.boxplot(data, tick_labels=present)
    ax.set_title("2025/26 points by position (>900 minutes)")
    ax.set_ylabel("total_points")
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "03-points-by-position.png", dpi=120)
    plt.close(fig)


def season_over_season(seasons: pd.DataFrame) -> None:
    """The honest baseline: does last season predict this season?

    Builds a lagged dataset by joining each player-season to their own previous
    season. This is the simplest legitimate forecasting question the data can
    answer, and it sets the bar any real model must beat.
    """
    section("5. Does last season predict the next one?")

    df = seasons[["player_id", "season_name", "total_points", "minutes", "position"]].copy()
    df = df.sort_values(["player_id", "season_name"])

    # shift(1) within each player gives that player's previous season row.
    df["prev_points"] = df.groupby("player_id")["total_points"].shift(1)
    df["prev_minutes"] = df.groupby("player_id")["minutes"].shift(1)
    df["prev_season"] = df.groupby("player_id")["season_name"].shift(1)

    pairs = df.dropna(subset=["prev_points"])
    # Only keep genuinely consecutive seasons — a gap means injury or a spell abroad.
    pairs = pairs[
        pairs["season_name"].str[:4].astype(int) - pairs["prev_season"].str[:4].astype(int) == 1
    ]
    print(f"Consecutive season pairs available: {len(pairs):,}")

    r = pairs["prev_points"].corr(pairs["total_points"])
    print(f"Correlation, previous season points vs this season points: r = {r:.3f}")
    print(f"That explains about {r**2 * 100:.0f}% of the variance.")

    # A naive "predict last season's points" baseline, for MAE reference.
    mae = (pairs["total_points"] - pairs["prev_points"]).abs().mean()
    print(f"\nBaseline MAE if you simply predict last season's total: {mae:.1f} points")

    starters = pairs[pairs["prev_minutes"] > MIN_MINUTES_STARTER]
    r_starters = starters["prev_points"].corr(starters["total_points"])
    print(
        f"\nRestricted to players who started regularly last season (>1800 mins, "
        f"n={len(starters):,}): r = {r_starters:.3f}"
    )
    print(
        "\nThe correlation DROPS from 0.59 to 0.37 once you look only at regular starters.\n"
        "That is the important result. Most of the apparent season-to-season persistence\n"
        "is just the 'did they play at all' signal — separating bench players from\n"
        "starters. Among players who all started regularly, predicting who scores more\n"
        "is genuinely hard.\n"
        "\nTwo consequences for the model:\n"
        "  1. Predict minutes first, points second. Availability is the dominant term.\n"
        "  2. Judge the model on regular starters only. A model scored across all\n"
        "     players looks good for the trivial reason that it predicts zero for\n"
        "     the quarter of the league that never plays."
    )

    fig, ax = plt.subplots(figsize=(7, 6))
    ax.scatter(pairs["prev_points"], pairs["total_points"], s=8, alpha=0.3, color="#3b0764")
    ax.set_xlabel("previous season total_points")
    ax.set_ylabel("this season total_points")
    ax.set_title(f"Season-over-season persistence (r = {r:.2f})")
    lim = max(pairs["prev_points"].max(), pairs["total_points"].max())
    ax.plot([0, lim], [0, lim], "--", color="#16a34a", linewidth=1, label="y = x")
    ax.legend()
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "04-season-over-season.png", dpi=120)
    plt.close(fig)


def value_analysis(players: pd.DataFrame) -> None:
    """Points per million by price bracket — is the expensive player worth it?"""
    section("6. Value: points per million by price bracket")

    df = players[players["minutes"] > MIN_MINUTES_CONTRIBUTOR].copy()
    df["points_per_million"] = df["total_points"] / df["price"]
    df["bracket"] = pd.cut(
        df["price"],
        bins=[0, 5, 6.5, 8, 10, 20],
        labels=["≤5.0", "5.0-6.5", "6.5-8.0", "8.0-10.0", ">10.0"],
    )
    summary = (
        df.groupby("bracket", observed=True)
        .agg(
            players=("id", "size"),
            mean_points=("total_points", "mean"),
            mean_ppm=("points_per_million", "mean"),
        )
        .round(1)
    )
    print(summary.to_string())
    print(
        "\nNote this is last season's points against THIS season's price, because\n"
        "pre-season the API still serves last season's totals. It measures how the\n"
        "market has priced past performance, not this season's value."
    )


def main() -> None:
    """Run every section of the analysis."""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        seasons, players = load(conn)

    print(f"Loaded {len(seasons):,} player-season rows and {len(players):,} current players.")
    survivorship_check(seasons)
    usable = xg_availability(seasons)
    correlations(usable)
    by_position(seasons)
    season_over_season(seasons)
    value_analysis(players)

    section("Charts written")
    for path in sorted(OUTPUT_DIR.glob("*.png")):
        print(f"  {path.relative_to(PROJECT_ROOT)}")


if __name__ == "__main__":
    main()
