"""Export data from SQLite into small, git-committable files.

Why this exists: GitHub Actions runners are ephemeral. The SQLite database does
not survive a run, and committing a binary .db to git would bloat history.

Two different problems, two different exports:

1. **Snapshots** (`data/snapshots/`) — a tiny CSV of price and transfer state,
   appended every few hours. The FPL API only ever shows the *current* value of
   `transfers_in_event`, so the only way to know the rate of change — which is
   what drives price rises and falls — is to sample it over time and diff.
   Nothing else can reconstruct this later, which makes it the one genuinely
   irreplaceable export.

2. **Exports** (`data/exports/`) — derived tables the frontend reads at build
   time. Written as JSON because that is what the frontend consumes directly;
   pandas reads it back with pd.read_json when needed. These are rebuildable
   from the API at any point, so they are a convenience rather than a record.

Run with:
    python scripts/export_data.py snapshot   # cheap, frequent
    python scripts/export_data.py full       # after a gameweek finishes
"""

from __future__ import annotations

import argparse
import json
import logging
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pandas as pd

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
SNAPSHOT_DIR = PROJECT_ROOT / "data" / "snapshots"
PRIORS_PATH = PROJECT_ROOT / "data" / "exports" / "priors.json"

# How far back the price-watch window looks. FPL settles price changes once
# a day at roughly 01:30 UK, so a day of samples is the natural unit.
PRICE_WATCH_HOURS = 24

# Below this many samples the deltas are noise, not a trend.
MIN_SNAPSHOTS_FOR_TREND = 2
EXPORT_DIR = PROJECT_ROOT / "data" / "exports"

# Only the columns that change through the day. Keeping this narrow is what
# makes an every-few-hours commit cheap enough to run forever.
SNAPSHOT_COLUMNS = [
    "id",
    "now_cost",
    "transfers_in_event",
    "transfers_out_event",
    "selected_by_percent",
    "cost_change_event",
    "status",
    "chance_of_playing_next_round",
]


def write_snapshot(conn: sqlite3.Connection) -> Path:
    """Append one price/transfer snapshot, named by UTC hour.

    Args:
        conn: Open connection to fpl.db.

    Returns:
        Path written.
    """
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)

    df = pd.read_sql(f"SELECT {', '.join(SNAPSHOT_COLUMNS)} FROM players", conn)
    captured_at = datetime.now(UTC)
    df.insert(0, "captured_at", captured_at.isoformat(timespec="seconds"))

    # One file per month keeps the directory small while staying append-only.
    #
    # Dedup is on the EXACT captured_at value, not a rounded hour. An earlier
    # version stripped every row sharing the same hour, which silently deleted a
    # real sample when a manual run landed in the same hour as a scheduled one.
    # For an export whose whole purpose is measuring change over time, dropping
    # a sample is the one unacceptable failure — extra samples cost nothing.
    path = SNAPSHOT_DIR / f"{captured_at:%Y-%m}.csv"
    if path.exists():
        existing = pd.read_csv(path)
        stamp = df["captured_at"].iloc[0]
        existing = existing[existing["captured_at"] != stamp]
        df = pd.concat([existing, df], ignore_index=True)
        df = df.sort_values(["captured_at", "id"], ignore_index=True)

    df.to_csv(path, index=False)
    print(f"snapshot: {len(df):,} rows -> {path.relative_to(PROJECT_ROOT)}")
    return path


# How a fixture's difficulty scales a player's baseline output. Deliberately
# gentle: fixture difficulty moves FPL returns, but far less than managers
# assume, and an aggressive curve would make the projection look authoritative
# when it is not.
DIFFICULTY_MULTIPLIER = {1: 1.25, 2: 1.12, 3: 1.0, 4: 0.88, 5: 0.75}

# How many gameweeks ahead to project.
PROJECTION_GAMEWEEKS = 5

# Minutes in a full season, used to turn appearances into a playing-time rate.
SEASON_MINUTES = 38 * 90

# Shrinkage strength, in games. A player needs roughly this many appearances
# before their own points-per-game outweighs the positional average. Ten is
# about a quarter of a season: enough to mean something, short enough that a
# genuine breakout is not suppressed all year.
SHRINKAGE_GAMES = 10

# Only players with at least this many minutes inform the positional prior.
# Including everyone would drag the baseline down with players who never play.
PRIOR_MIN_MINUTES = 900


def positional_priors(players: pd.DataFrame) -> dict[str, float]:
    """Median points per game by position, among players who actually played.

    Derived from the data rather than hardcoded, so it tracks rule changes --
    the 2025/26 defensive-contribution points, for instance, moved defender
    scoring materially.

    Args:
        players: Frame with `position`, `points_per_game` and `minutes`.

    Returns:
        position -> median points per game. Falls back to 3.0 for a position
        with no qualifying players, which only happens on tiny test fixtures.
    """
    regulars = players[players["minutes"] >= PRIOR_MIN_MINUTES]
    priors: dict[str, float] = {}

    for position in ("GKP", "DEF", "MID", "FWD"):
        group = regulars[regulars["position"] == position]["points_per_game"]
        priors[position] = float(group.median()) if len(group) else 3.0

    return priors


def add_projection(players: pd.DataFrame, conn: sqlite3.Connection) -> pd.DataFrame:
    """Attach a naive per-gameweek points projection to each player.

    **This is not a model.** It is transparent arithmetic, published so the site
    has a forward-looking column before the trained model exists. Three terms:

        rate      points per game, shrunk toward the positional median so a
                  player with one good appearance is not rated as elite
        minutes   share of available minutes played last season, because
                  availability dominates FPL returns far more than talent
        fixture   FPL's own difficulty rating, mapped to a gentle multiplier

        projection = rate x minutes_share x availability x fixture_multiplier

    The shrinkage and minutes terms exist because of a specific finding in the
    EDA (docs/eda-findings.md): season-over-season correlation drops from 0.59
    to 0.37 once you look only at regular starters, meaning most apparent
    predictability is just "did they play at all". Without those terms a backup
    goalkeeper with one 7-point cameo out-projects Haaland.

    Everything it leans on is backward-looking, so it will over-rate last
    season's performers and miss every breakout. The UI labels it "Proj" rather
    than "xP" so it is never confused with the real model.

    Args:
        players: The players export frame, including `team` and `position`.
        conn: Open connection, for fixtures and gameweeks.

    Returns:
        The frame with a `proj` column: a list of PROJECTION_GAMEWEEKS floats.
    """
    upcoming = [
        row[0]
        for row in conn.execute(
            "SELECT id FROM gameweeks WHERE finished = 0 ORDER BY id LIMIT ?",
            (PROJECTION_GAMEWEEKS,),
        )
    ]

    fixtures = pd.read_sql(
        """
        SELECT f.event, h.short_name AS home, a.short_name AS away,
               f.team_h_difficulty, f.team_a_difficulty
        FROM fixtures f
        LEFT JOIN teams h ON h.id = f.team_h
        LEFT JOIN teams a ON a.id = f.team_a
        WHERE f.event IS NOT NULL
        """,
        conn,
    )

    # team -> event -> list of difficulties. Built once rather than per player.
    by_team: dict[str, dict[int, list[int]]] = {}
    for _, fixture in fixtures.iterrows():
        event = int(fixture["event"])
        if event not in upcoming:
            continue
        for side, difficulty in (
            (fixture["home"], fixture["team_h_difficulty"]),
            (fixture["away"], fixture["team_a_difficulty"]),
        ):
            if pd.isna(side) or pd.isna(difficulty):
                continue
            by_team.setdefault(side, {}).setdefault(event, []).append(int(difficulty))

    priors = positional_priors(players)

    def availability_of(player: pd.Series) -> float:
        """Probability the player features, from status and injury percentage."""
        if player.get("status") == "a":
            return 1.0
        # An explicit percentage beats the status flag; a flagged player with
        # no percentage is treated as not playing.
        chance = player.get("chance_of_playing_next_round")
        return float(chance) / 100 if pd.notna(chance) else 0.0

    def rate_of(player: pd.Series) -> float:
        """Points per game, shrunk toward the positional median."""
        observed = float(player.get("points_per_game") or 0)
        minutes = float(player.get("minutes") or 0)
        prior = priors.get(player.get("position"), 3.0)

        games = minutes / 90
        weight = games / (games + SHRINKAGE_GAMES)
        return observed * weight + prior * (1 - weight)

    def project(player: pd.Series) -> list[float]:
        minutes = float(player.get("minutes") or 0)
        minutes_share = min(minutes / SEASON_MINUTES, 1.0)

        expected = rate_of(player) * minutes_share * availability_of(player)
        schedule = by_team.get(player.get("team"), {})

        return [
            round(
                sum(expected * DIFFICULTY_MULTIPLIER.get(d, 1.0) for d in schedule.get(event, [])),
                2,
            )
            for event in upcoming
        ]

    result = players.copy()
    result["proj"] = result.apply(project, axis=1)
    return result


def write_rules(bootstrap_path: Path | None = None) -> Path | None:
    """Export the game's own rules: chip windows, budget, squad limits.

    The frontend used to hardcode "£100m" and "max 3 per club". Those are
    published by the API in `game_settings`, and FPL does change them between
    seasons — the free-transfer cap moved from 2 to 5, and chips became
    twice-per-season. Reading them from the source means a rule change arrives
    with the next data pull instead of needing a code edit.

    Args:
        bootstrap_path: Raw bootstrap-static JSON. Defaults to the newest
            archived pull.

    Returns:
        Path written, or None if no raw bootstrap is available.
    """
    if bootstrap_path is None:
        archived = sorted((PROJECT_ROOT / "data" / "raw").glob("bootstrap-static-*.json"))
        if not archived:
            print("rules: no archived bootstrap-static, skipping")
            return None
        bootstrap_path = archived[-1]

    bootstrap = json.loads(bootstrap_path.read_text(encoding="utf-8"))
    settings = bootstrap.get("game_settings", {})

    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    path = EXPORT_DIR / "rules.json"

    payload = {
        # squad_total_spend is in tenths of a million, like every other price.
        "budget": settings.get("squad_total_spend", 1000) / 10,
        "squad_size": settings.get("squad_squadsize", 15),
        "starting_xi": settings.get("squad_squadplay", 11),
        "max_per_club": settings.get("squad_team_limit", 3),
        # One free transfer a week, plus however many the game lets you bank.
        "max_free_transfers": 1 + settings.get("max_extra_free_transfers", 0),
        # Each chip appears once per half of the season, with its own window.
        "chips": [
            {
                "id": chip["id"],
                "name": chip["name"],
                "type": chip.get("chip_type"),
                "start_event": chip.get("start_event"),
                "stop_event": chip.get("stop_event"),
            }
            for chip in bootstrap.get("chips", [])
        ],
    }

    path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    print(f"export: rules ({len(payload['chips'])} chips) -> {path.relative_to(PROJECT_ROOT)}")
    return path


# Stats carried forward from last season, prefixed `last_` on each player.
LAST_SEASON_STATS = [
    "minutes",
    "starts",
    "total_points",
    "goals_scored",
    "assists",
    "expected_goals",
    "expected_assists",
    "defensive_contribution",
    "saves",
    "bonus",
    "clean_sheets",
    "influence",
    "creativity",
    "threat",
]


def add_last_season(df: pd.DataFrame) -> pd.DataFrame:
    """Attach last season's totals to every player.

    **Why this has to be here.** Season totals reset in August, so from the
    first refresh of a new season the export describes a league where nobody
    has done anything. Every page that needs a season of evidence — the
    percentile radar, the scatter plot, any per-90 rate — then has nothing to
    work with, and quietly shows an empty chart or a row of zeros. That is
    exactly what happened: `players.json` went from 311 players with 450+
    minutes to none, overnight, and three pages went blank.

    Carrying the previous season alongside the current one means a page can
    weigh the two instead of being handed only the emptier of them.

    Args:
        df: The players frame, holding this season's totals.

    Returns:
        The frame with a `last_` column per stat. Zeros for anyone who was not
        in the league last season, which is the truth about them.
    """
    if not PRIORS_PATH.exists():
        logger.warning("no priors at %s — last season will be missing", PRIORS_PATH)
        return df

    payload = json.loads(PRIORS_PATH.read_text(encoding="utf-8"))
    priors = pd.DataFrame(payload.get("players", []))

    if priors.empty:
        return df

    priors = priors.rename(columns={stat: f"last_{stat}" for stat in LAST_SEASON_STATS})
    keep = ["id", *[f"last_{stat}" for stat in LAST_SEASON_STATS if f"last_{stat}" in priors]]

    merged = df.merge(priors[keep], on="id", how="left")
    return merged.fillna({column: 0 for column in keep if column != "id"})


def write_exports(conn: sqlite3.Connection) -> list[Path]:
    """Write the derived tables the frontend consumes.

    Args:
        conn: Open connection to fpl.db.

    Returns:
        Paths written.
    """
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)

    queries = {
        "players": """
            SELECT p.id, p.code, p.web_name, p.full_name, p.position,
                   t.short_name AS team, t.code AS team_code,
                   p.price, p.total_points, p.minutes, p.starts, p.form,
                   p.points_per_game, p.selected_by_percent, p.status, p.news,
                   p.chance_of_playing_next_round, p.news_added,
                   p.goals_scored, p.assists, p.clean_sheets, p.goals_conceded,
                   p.saves, p.bonus, p.bps,
                   p.influence, p.creativity, p.threat, p.ict_index,
                   p.expected_goals, p.expected_assists,
                   p.expected_goal_involvements, p.expected_goals_conceded,
                   p.expected_goals_per_90, p.expected_assists_per_90,
                   p.expected_goal_involvements_per_90, p.expected_goals_conceded_per_90,
                   p.clean_sheets_per_90, p.saves_per_90, p.starts_per_90,
                   p.defensive_contribution, p.defensive_contribution_per_90,
                   p.tackles, p.recoveries, p.clearances_blocks_interceptions
            FROM players p LEFT JOIN teams t ON t.id = p.team_id
            ORDER BY p.total_points DESC
        """,
        "teams": "SELECT * FROM teams ORDER BY id",
        "fixtures": """
            SELECT f.id, f.event, f.kickoff_time, f.finished,
                   h.short_name AS home, a.short_name AS away,
                   f.team_h_score, f.team_a_score,
                   f.team_h_difficulty, f.team_a_difficulty
            FROM fixtures f
            LEFT JOIN teams h ON h.id = f.team_h
            LEFT JOIN teams a ON a.id = f.team_a
            ORDER BY f.event, f.kickoff_time
        """,
        "gameweeks": "SELECT * FROM gameweeks ORDER BY id",
        "player_gameweeks": "SELECT * FROM player_gameweeks ORDER BY player_id, round",
    }

    written = []
    for name, sql in queries.items():
        df = pd.read_sql(sql, conn)
        if name == "players":
            df = add_projection(df, conn)
            df = add_last_season(df)
        path = EXPORT_DIR / f"{name}.json"
        # orient="records" gives a plain array of objects — the shape the
        # frontend expects, and readable back via pd.read_json.
        df.to_json(path, orient="records", indent=1)
        written.append(path)
        print(f"export: {len(df):>6,} rows -> {path.relative_to(PROJECT_ROOT)}")

    # A tiny manifest so the frontend can show data freshness honestly rather
    # than implying it is live.
    manifest = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "counts": {name: len(pd.read_sql(sql, conn)) for name, sql in queries.items()},
    }
    manifest_path = EXPORT_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    written.append(manifest_path)
    print(f"export: manifest -> {manifest_path.relative_to(PROJECT_ROOT)}")

    rules_path = write_rules()
    if rules_path is not None:
        written.append(rules_path)

    return written


def load_snapshots() -> pd.DataFrame:
    """Read every snapshot CSV into one frame, oldest first.

    Returns:
        All samples ever taken, or an empty frame if none exist yet.
    """
    files = sorted(SNAPSHOT_DIR.glob("*.csv"))
    if not files:
        return pd.DataFrame()

    frames = [pd.read_csv(path) for path in files]
    combined = pd.concat(frames, ignore_index=True)
    combined["captured_at"] = pd.to_datetime(combined["captured_at"], utc=True)
    return combined.sort_values("captured_at")


def write_price_watch(conn: sqlite3.Connection) -> Path:
    """Derive who is gaining and losing owners, and write it for the frontend.

    Two signals, because they become available at different times:

    * **Ownership drift** — the change in `selected_by_percent`. Works all year
      round, including pre-season, and is the only signal available before a
      gameweek opens.
    * **Net transfers** — `transfers_in_event` minus `transfers_out_event`.
      These count transfers *within the current gameweek*, so they sit at zero
      until Gameweek 1 opens and are the sharper signal once they move.

    Neither is a price prediction. FPL's own change thresholds are unpublished
    and depend on ownership, so this is deliberately reported as pressure, not
    as a forecast.

    Args:
        conn: Open connection to fpl.db, for current player metadata.

    Returns:
        Path written.
    """
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    path = EXPORT_DIR / "price_watch.json"

    snapshots = load_snapshots()
    players = pd.read_sql(
        """
        SELECT p.id, p.web_name, p.position, p.price, t.short_name AS team
        FROM players p LEFT JOIN teams t ON t.id = p.team_id
        """,
        conn,
    )

    payload: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "window_hours": PRICE_WATCH_HOURS,
        "snapshots": 0,
        "has_transfer_data": False,
        "movers": [],
    }

    if snapshots.empty:
        path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(f"price watch: no snapshots yet -> {path.relative_to(PROJECT_ROOT)}")
        return path

    latest_time = snapshots["captured_at"].max()
    window = snapshots[
        snapshots["captured_at"] >= latest_time - pd.Timedelta(hours=PRICE_WATCH_HOURS)
    ]
    capture_times = sorted(window["captured_at"].unique())
    payload["snapshots"] = len(capture_times)
    payload["window_from"] = pd.Timestamp(capture_times[0]).isoformat()
    payload["window_to"] = pd.Timestamp(latest_time).isoformat()

    if len(capture_times) < MIN_SNAPSHOTS_FOR_TREND:
        path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(
            f"price watch: only {len(capture_times)} sample(s) -> {path.relative_to(PROJECT_ROOT)}"
        )
        return path

    first = window[window["captured_at"] == capture_times[0]].set_index("id")
    last = window[window["captured_at"] == latest_time].set_index("id")
    hours = max((latest_time - capture_times[0]) / pd.Timedelta(hours=1), 1e-6)

    joined = last.join(first, rsuffix="_first", how="inner")

    # A NULL anywhere in these columns propagates to NaN and then blows up the
    # int() casts below. The schema permits NULL and the API has changed shape
    # between seasons, so treat a missing count as zero movement rather than
    # letting one bad field take down the whole export.
    numeric = [
        "selected_by_percent",
        "selected_by_percent_first",
        "transfers_in_event",
        "transfers_out_event",
        "transfers_in_event_first",
        "transfers_out_event_first",
        "cost_change_event",
    ]
    for column in numeric:
        if column in joined.columns:
            joined[column] = pd.to_numeric(joined[column], errors="coerce").fillna(0)
    joined["ownership_delta"] = joined["selected_by_percent"] - joined["selected_by_percent_first"]
    joined["net_transfers"] = joined["transfers_in_event"] - joined["transfers_out_event"]
    joined["net_transfers_first"] = (
        joined["transfers_in_event_first"] - joined["transfers_out_event_first"]
    )
    joined["net_transfer_delta"] = joined["net_transfers"] - joined["net_transfers_first"]
    joined["transfers_per_hour"] = joined["net_transfer_delta"] / hours

    payload["has_transfer_data"] = bool((joined["net_transfers"].abs() > 0).any())

    movers = joined.join(players.set_index("id"), how="inner", rsuffix="_now")
    # Keep only players actually moving, so the frontend never has to filter
    # a 592-row payload down to the handful that matter.
    moving = (movers["ownership_delta"].abs() > 0) | (movers["net_transfer_delta"].abs() > 0)
    movers = movers[moving]
    movers = movers.reindex(movers["ownership_delta"].abs().sort_values(ascending=False).index)

    payload["movers"] = [
        {
            "id": int(idx),
            "web_name": row["web_name"],
            "team": row["team"],
            "position": row["position"],
            "price": float(row["price"]),
            "ownership": round(float(row["selected_by_percent"]), 1),
            "ownership_delta": round(float(row["ownership_delta"]), 2),
            "net_transfer_delta": int(row["net_transfer_delta"]),
            "transfers_per_hour": round(float(row["transfers_per_hour"]), 1),
            "cost_change_event": int(row["cost_change_event"]),
        }
        for idx, row in movers.head(60).iterrows()
    ]

    path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    print(
        f"price watch: {len(payload['movers'])} mover(s) from {len(capture_times)} samples "
        f"-> {path.relative_to(PROJECT_ROOT)}"
    )
    return path


def main(argv: list[str] | None = None) -> int:
    """Run an export. Returns a process exit code."""
    parser = argparse.ArgumentParser(description="Export FPL data to git-committable files.")
    parser.add_argument(
        "mode",
        choices=["snapshot", "full"],
        help="snapshot = price/transfer state only; full = snapshot plus frontend exports",
    )
    args = parser.parse_args(argv)

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        write_snapshot(conn)
        # Price watch is recomputed on every run, including the cheap 3-hourly
        # one — that frequency is the entire point of the feature.
        write_price_watch(conn)
        if args.mode == "full":
            write_exports(conn)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
