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
    python -m scripts.export_data snapshot   # cheap, frequent
    python -m scripts.export_data full       # after a gameweek finishes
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

from scripts import scout
from src.features.price_history import daily_history
from src.features.price_nights import nights, tonight
from src.features.scout import load_current
from src.features.team_form import match_rows, summarise
from src.features.teams import match_totals
from src.ingestion.database import STILL_TO_PICK
from src.models.price import forecast

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
SNAPSHOT_DIR = PROJECT_ROOT / "data" / "snapshots"
PRIORS_PATH = PROJECT_ROOT / "data" / "exports" / "priors.json"

# How far back the price-watch window looks. FPL settles price changes once
# a day at midnight UK time, so a day of samples is the natural unit.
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


# How many gameweeks ahead to project. Fifteen: a planner that sees five weeks
# cannot plan a Wildcard or a run of fixtures, and a rotation pair is judged
# on how its fixtures interleave over a long run, where ten can hide the
# clashes. The players table sums only the first five.
PROJECTION_GAMEWEEKS = 15


def availability(player: pd.Series) -> float:
    """Probability the player features, from FPL's status flag and injury percentage.

    An explicit percentage beats the status flag; a flagged player with no
    percentage is treated as not playing.
    """
    if player.get("status") == "a":
        return 1.0
    chance = player.get("chance_of_playing_next_round")
    return float(chance) / 100 if pd.notna(chance) else 0.0


def upcoming_gameweeks(conn: sqlite3.Connection, count: int) -> list[int]:
    """The next `count` gameweeks a manager can still pick a team for.

    Starts at the next deadline, the same gameweeks the planner and player
    pages label, so `proj[0]` always means "the next deadline". A gameweek
    under way is not finished, but its deadline has passed and no transfer
    can touch it; counting it shifted every projection one column early for
    about half of each week. With no next deadline (the season is over) it
    falls back to whatever is unfinished.
    """
    rows = conn.execute(
        f"""
        SELECT id FROM gameweeks
        WHERE finished = 0
          AND {STILL_TO_PICK.format(event="id")}
        ORDER BY id LIMIT ?
        """,
        (count,),
    )
    return [row[0] for row in rows]


def add_projection(players: pd.DataFrame, conn: sqlite3.Connection) -> pd.DataFrame:
    """Attach each player's expected points for each of the next few gameweeks.

    The numbers are the scout's (scripts/scout.py): expected points per fixture
    from shrunk xG/xA rates, playing time, team quality and the opponent — the
    model back-tested in model-log Experiments 2 and 3. This column used to be
    separate arithmetic (points per game x a share of a full season's minutes x
    fixture difficulty), written before a ball was kicked. It broke the moment
    the season started: it divided *this* season's minutes by a whole season's,
    so after five gameweeks an ever-present starter counted as playing 13% of
    the time, and Haaland projected 3.0 points over five gameweeks against the
    scout's 24.2. One model now feeds the scout, the players table and the
    planner, so they cannot disagree.

    The one thing added here is availability: the scout ignores FPL's injury
    flag, and the planner should not pick a player who is not going to play.

    Args:
        players: The players export frame, with `id`, `status` and
            `chance_of_playing_next_round`.
        conn: Open connection, for the season so far and the fixtures.

    Returns:
        The frame with a `proj` column: one float per upcoming gameweek, in
        gameweek order from the next deadline (see upcoming_gameweeks) — a
        double gameweek summed, a blank gameweek zero.
    """
    upcoming = upcoming_gameweeks(conn, PROJECTION_GAMEWEEKS)
    projection, _ = scout.project(conn, PROJECTION_GAMEWEEKS)
    per_round = (
        projection.groupby(["player_key", "round"])["xp"].sum()
        if not projection.empty
        else pd.Series(dtype=float)
    )

    def expected(player: pd.Series) -> list[float]:
        share = availability(player)
        return [
            round(float(per_round.get((int(player["id"]), event), 0.0)) * share, 2)
            for event in upcoming
        ]

    result = players.copy()
    result["proj"] = result.apply(expected, axis=1)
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


def write_price_history() -> Path:
    """Each player's price and ownership, one point a day, for player pages.

    Written compact: it is the largest export (every player, every day) and
    only ever read at build time, one player per page.
    """
    path = EXPORT_DIR / "price_history.json"
    history = daily_history(load_snapshots())
    path.write_text(json.dumps(history, separators=(",", ":")), encoding="utf-8")
    print(
        f"export: price history, {len(history['players'])} players x {len(history['days'])} days"
        f" -> {path.relative_to(PROJECT_ROOT)}"
    )
    return path


def write_team_form(conn: sqlite3.Connection) -> Path:
    """Each club's recent record, season averages and league ranks.

    Read by the lineups page (both sides of a fixture) and each club's page.
    Keyed by short name, which is how the frontend refers to clubs.
    """
    path = EXPORT_DIR / "team_form.json"
    current = load_current(conn)
    teams = pd.read_sql("SELECT name, short_name FROM teams", conn)
    short = dict(zip(teams["name"], teams["short_name"], strict=True))

    fixtures = pd.read_sql(
        """
        SELECT f.id AS fixture, f.kickoff_time, h.name AS home, a.name AS away,
               h.short_name AS home_short, a.short_name AS away_short,
               f.team_h_score AS home_score, f.team_a_score AS away_score
        FROM fixtures f
        JOIN teams h ON h.id = f.team_h
        JOIN teams a ON a.id = f.team_a
        WHERE f.finished = 1 AND f.team_h_score IS NOT NULL
        """,
        conn,
    )
    summary = summarise(match_rows(match_totals(current), fixtures)) if not current.empty else {}

    payload = {
        "generated_at": datetime.now(UTC).isoformat(),
        "teams": {short.get(name, name): form for name, form in summary.items()},
    }
    path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    print(f"export: team form for {len(summary)} clubs -> {path.relative_to(PROJECT_ROOT)}")
    return path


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
                   p.tackles, p.recoveries, p.clearances_blocks_interceptions,
                   p.penalties_order, p.direct_freekicks_order,
                   p.corners_and_indirect_freekicks_order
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


def price_forecast(
    snapshots: pd.DataFrame, conn: sqlite3.Connection, players: pd.DataFrame
) -> dict:
    """Tonight's price-change forecast (Experiment 10), or {} if it cannot be made.

    Trained afresh on every run from the committed snapshots, and tested
    walk-forward on the same run, so the evidence printed beside the list is
    always about the model that made it.
    """
    try:
        deadlines = pd.to_datetime(
            pd.read_sql("SELECT deadline_time FROM gameweeks", conn)["deadline_time"], utc=True
        )
        history = nights(snapshots, deadlines)
        return forecast(history, tonight(snapshots, deadlines), players)
    except Exception:
        logger.exception("price forecast failed; publishing the price watch without it")
        return {}


def official_prices(conn: sqlite3.Connection) -> dict | None:
    """FPL's own price-change figures at this pull, for when the site cannot reach FPL.

    The price page reads these live from the API (frontend/app/api/prices), so
    this is what it draws first and what it keeps if that request fails. The
    shape is the route's: columns once, then a row per player
    (frontend/lib/prices.ts, PricePayload).

    Returns:
        The payload, or None if FPL sent no price-change figures.
    """
    rows = pd.read_sql(
        """
        SELECT p.id, p.web_name, t.short_name AS team, p.team_code, p.position, p.status,
               p.now_cost AS cost,
               COALESCE(p.cost_change_start, 0) AS cost_start,
               COALESCE(p.transfers_in_event, 0) - COALESCE(p.transfers_out_event, 0) AS net,
               p.price_change_percent AS progress,
               COALESCE(p.price_change_projected, p.price_change_percent) AS projected,
               COALESCE(p.price_change_likelihood, 0) AS likelihood,
               p.price_change_locked_until AS locked_until,
               COALESCE(p.price_change_calibrating, 0) AS calibrating,
               p.snapshot_at
        FROM players p LEFT JOIN teams t ON t.id = p.team_id
        WHERE p.price_change_percent IS NOT NULL
        ORDER BY p.id
        """,
        conn,
    )
    if rows.empty:
        return None

    pulled = pd.Timestamp(rows["snapshot_at"].max())
    rows = rows.drop(columns="snapshot_at")
    rows["calibrating"] = rows["calibrating"].astype(bool)
    # Changes land at midnight UK time. The live figures carry FPL's own list.
    midnight = pulled.tz_convert("Europe/London").normalize() + pd.DateOffset(days=1)
    table = rows.astype(object).where(rows.notna(), None)
    return {
        "updated_at": pulled.isoformat(timespec="seconds"),
        "deadlines": [midnight.tz_convert("UTC").isoformat()],
        "players": {"keys": list(table.columns), "rows": table.to_numpy().tolist()},
        "changes": None,
    }


def write_price_watch(conn: sqlite3.Connection) -> Path:
    """Derive who is gaining and losing owners, and write it for the frontend.

    Two signals, because they become available at different times:

    * **Ownership drift** — the change in `selected_by_percent`. Works all year
      round, including pre-season, and is the only signal available before a
      gameweek opens.
    * **Net transfers** — `transfers_in_event` minus `transfers_out_event`.
      These count transfers *within the current gameweek*, so they sit at zero
      until Gameweek 1 opens and are the sharper signal once they move.

    Neither is a price prediction. FPL publishes its own, which goes in
    `official` (see official_prices).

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
        "official": official_prices(conn),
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

    joined = last.merge(
        first, left_index=True, right_index=True, how="inner", suffixes=("", "_first")
    )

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

    movers = joined.merge(
        players.set_index("id"),
        left_index=True,
        right_index=True,
        how="inner",
        suffixes=("", "_now"),
    )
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

    payload["forecast"] = price_forecast(snapshots, conn, players)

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
            write_team_form(conn)
            write_price_history()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
