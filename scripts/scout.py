"""The Scout: who is worth buying for the gameweeks ahead.

    python -m scripts.scout backtest    # does it actually pick better players?
    python -m scripts.scout live        # ...this season, as the site would have
    python -m scripts.scout export      # write the frontend's scout.json

Run as a module, not as a path: `src` is only importable from the project root.

The backtest and the export share every line of feature building, so the thing
being measured is the thing being shipped.
"""

from __future__ import annotations

import argparse
import json
import logging
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

from src.features.scout import (
    attach_context,
    blend_strength,
    gameweek_fixtures,
    load_current,
    player_rates,
    playing_time,
    upcoming_fixtures,
)
from src.features.teams import match_totals, team_strength
from src.models.minutes_live import predict_next
from src.models.scout import DEFCON_THRESHOLD, Context, expected_points
from src.models.scout_eval import SHORTLIST, backtest, override_minutes, score_gameweek

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
EXPORT_PATH = PROJECT_ROOT / "data" / "exports" / "scout.json"
CLEAN_SHEETS_PATH = PROJECT_ROOT / "data" / "exports" / "clean_sheets.json"

# Gameweeks of clean-sheet odds for the player pages and rotations: the same
# fifteen the projections cover.
CLEAN_SHEET_HORIZON = 15
PRIORS_PATH = PROJECT_ROOT / "data" / "exports" / "priors.json"

# Gameweeks to look ahead. Far enough to reward a good run of fixtures, short
# enough that the projection is not pretending to know about November.
HORIZON = 5

# Minutes that count as having started, matching the FPL scoring threshold.
STARTER_MINUTES = 60

# Ownership bands. A pick nobody has is only worth flagging if it is also good;
# these split the shortlist rather than filter it.
DIFFERENTIAL_MAX = 5.0
SPICY_MAX = 10.0

# How many players the export carries. A scout page is a shortlist, not a
# database — the players table already exists for browsing everyone, and
# shipping all 561 projections costs 670KB of payload nobody reads.
EXPORT_LIMIT = 200

# The archive season used as the prior for team quality and player rates.
PRIOR_SEASON = "2025-26"
PRIOR_SEASON_FPL = "2025/26"

ARCHIVE_QUERY = """
    SELECT season, element AS player_key, position, team, round, fixture, minutes,
           was_home, expected_goals, expected_assists, defensive_contribution,
           saves, bonus, goals_scored, total_points, selected
    FROM player_gameweek_history
    WHERE position IN ('GKP', 'DEF', 'MID', 'FWD')
"""


def run_backtest(conn: sqlite3.Connection) -> int:
    """Score the scout against the alternatives, season by season."""
    rows = pd.read_sql(ARCHIVE_QUERY, conn)
    if rows.empty:
        raise SystemExit("No archive to test against — run scripts.import_history first.")

    heading = "The Scout, back-tested — mean points scored by a 20-player shortlist"
    print(f"\n{'=' * 92}\n{heading}\n{'=' * 92}")

    results = [backtest(rows, season) for season in sorted(rows["season"].unique())]
    for result in results:
        print(result.summary())

    scored = [r for r in results if r.gameweeks]
    if scored:
        print(
            f"\n{'mean':<18} scout {np.mean([r.picked for r in scored]):5.2f}  "
            f"total-points {np.mean([r.by_total_points for r in scored]):5.2f}  "
            f"ownership {np.mean([r.by_ownership for r in scored]):5.2f}  "
            f"league {np.mean([r.everyone for r in scored]):5.2f}"
        )

    print(
        "\nEvery pick who did not feature scores zero, so a shortlist full of rotation\n"
        "risks is punished rather than quietly excused. 'league' is the mean over every\n"
        "registered player, which is what picking at random would get you."
    )
    return 0


def replay(conn: sqlite3.Connection) -> list[dict]:
    """Replay the shipped scout over every finished gameweek of this season.

    The backtest runs on past seasons and waits five gameweeks for team form,
    so it cannot say how the scout is doing *now*. This asks the question that
    matters: before each gameweek, with only what was known then plus last
    season's priors, what would the site have recommended — and what did those
    players go on to score?

    One small leak, accepted: the roster is today's, so a player who changed
    clubs on deadline day is projected at his new club for gameweeks he played
    at his old one. It affects a handful of players, never the shortlist logic.

    Returns:
        One score_gameweek() result per finished gameweek, plus its `round`.
    """
    current = load_current(conn)
    if current.empty:
        return []

    roster = load_roster(conn)
    prior_totals, prior_strength = load_priors()
    last_season = prior_totals.set_index("player_key")["total_points"]

    finished = [row[0] for row in conn.execute("SELECT id FROM gameweeks WHERE finished = 1")]

    results = []
    for gameweek in sorted(finished):
        played = current[current["round"] < gameweek]
        projection, _ = build_projection(
            played, roster, prior_totals, prior_strength, gameweek_fixtures(conn, gameweek)
        )
        if projection.empty:
            continue

        result = score_gameweek(
            projection.groupby("player_key")["xp"].sum(),
            current[current["round"] == gameweek].groupby("player_key")["total_points"].sum(),
            {
                "points so far": played.groupby("player_key")["total_points"].sum(),
                "last season": last_season,
            },
        )
        results.append({"round": int(gameweek), **result})
    return results


def run_live(conn: sqlite3.Connection) -> int:
    """Print replay() as a table."""
    results = replay(conn)
    if not results:
        raise SystemExit("No gameweeks this season yet — run src.ingestion.pull_data --gameweeks.")

    heading = f"The Scout, live — mean points of a {SHORTLIST}-player shortlist, this season"
    print(f"\n{'=' * 84}\n{heading}\n{'=' * 84}")
    print(
        f"{'GW':>3}  {'scout':>6}  {'(xP)':>6}  {'pts so far':>10}  {'last season':>11}"
        f"  {'league':>6}  {'rho':>5}"
    )
    for result in results:
        print(
            f"{result['round']:>3}  {result['scout']:6.2f}  {result['scout_xp']:6.2f}"
            f"  {result['points so far']:10.2f}  {result['last season']:11.2f}"
            f"  {result['league']:6.2f}  {result['rho']:5.2f}"
        )

    mean = pd.DataFrame(results).drop(columns="round").mean()
    print(
        f"{'all':>3}  {mean['scout']:6.2f}  {mean['scout_xp']:6.2f}"
        f"  {mean['points so far']:10.2f}  {mean['last season']:11.2f}"
        f"  {mean['league']:6.2f}  {mean['rho']:5.2f}"
    )

    print(
        "\n(xP) is what the scout expected its shortlist to score. Far above 'scout'\n"
        "means overconfident; the gap is the thing to watch as the season fills in.\n"
        "'pts so far' is blank in gameweek one, when nobody has any."
    )
    return 0


def load_priors() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Last season, from the committed file rather than the database.

    Read from disk on purpose. The archive and the per-player season history
    are built by one-off commands into a gitignored database, so a scheduled
    run has neither — and a scout with no prior is not a worse scout, it is a
    different and much stupider one. Committing the derived numbers is what
    makes the scheduled export produce the same answer as a local run.

    Returns:
        (player totals, team strength), both keyed the way the features expect.

    Raises:
        SystemExit: if the file is missing. Failing loudly beats publishing a
            shortlist built on nothing, which is exactly what happened before.
    """
    if not PRIORS_PATH.exists():
        raise SystemExit(
            f"No priors at {PRIORS_PATH}. The scout needs last season to say anything\n"
            "useful before this one has been played. Generate it with:\n"
            "  python -m scripts.export_priors"
        )

    payload = json.loads(PRIORS_PATH.read_text(encoding="utf-8"))

    players = pd.DataFrame(payload["players"]).rename(columns={"id": "player_key"})
    teams = pd.DataFrame(payload["teams"])

    return players, teams


def load_roster(conn: sqlite3.Connection) -> pd.DataFrame:
    """Every pickable footballer, with position and club as the API has them now."""
    return pd.read_sql(
        """
        SELECT p.id AS player_key, p.position, t.name AS team
        FROM players p LEFT JOIN teams t ON t.id = p.team_id
        WHERE p.position IN ('GKP', 'DEF', 'MID', 'FWD')
        """,
        conn,
    )


def build_projection(  # noqa: PLR0913 - five inputs plus one optional override
    current: pd.DataFrame,
    roster: pd.DataFrame,
    prior_totals: pd.DataFrame,
    prior_strength: pd.DataFrame,
    fixtures: pd.DataFrame,
    *,
    minutes: pd.DataFrame | None = None,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Project `fixtures` from the matches in `current`. No I/O.

    Split out of project() so the live replay can hand it this season's rows
    up to any cutoff and get exactly the projection the site would have shown
    then — the thing measured stays the thing shipped.

    Args:
        current: This season's per-player-per-match rows, already cut to
            whatever is meant to be known.
        roster: Every pickable player (see load_roster).
        prior_totals: Last season's per-player totals.
        prior_strength: Last season's team quality.
        fixtures: The matches to project, in upcoming_fixtures' shape.
        minutes: Optional `player_key`, `p60`, `p_play` from the minutes model
            (Experiment 9), replacing the heuristic for the players it covers.

    Returns:
        The per-player-per-fixture projection, and the team quality table.
    """
    current_totals = match_totals(current) if not current.empty else pd.DataFrame()
    current_strength = (
        team_strength(current_totals).drop(columns=["season"])
        if not current_totals.empty
        else pd.DataFrame()
    )

    strength = blend_strength(current_strength, prior_strength)

    rates = player_rates(current, prior=prior_totals, roster=roster)
    # Matches each club has actually played, which in August differs by club.
    team_matches = (
        current.groupby("team")["fixture"].nunique() if not current.empty else pd.Series(dtype=int)
    )
    rates = playing_time(rates, team_matches)
    if minutes is not None and not minutes.empty:
        rates = override_minutes(rates, minutes)

    frame = attach_context(fixtures, rates, strength)

    if frame.empty:
        return frame, strength

    # League averages come from whichever season has enough matches to define
    # them, which in August is last season.
    context = Context.from_totals(prior_strength)

    return expected_points(frame, context), strength


def project(
    conn: sqlite3.Connection, horizon: int, minutes: pd.DataFrame | None = None
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Project every player over the next `horizon` gameweeks.

    The chance of playing an hour comes from the minutes model where the
    archive is in the database to train it (Experiment 9), and from the
    heuristic otherwise. Every page built from this projection (the Scout,
    the planner's figures, captaincy, lineups) therefore agrees.

    Args:
        conn: Open connection to fpl.db.
        horizon: Gameweeks to project.
        minutes: predict_next()'s output, if the caller already has it;
            otherwise it is computed here.

    Returns:
        The per-player-per-fixture projection, and the team quality table.
    """
    prior_totals, prior_strength = load_priors()
    if minutes is None:
        minutes = predict_next(conn)

    return build_projection(
        load_current(conn),
        load_roster(conn),
        prior_totals,
        prior_strength,
        upcoming_fixtures(conn, horizon),
        minutes=minutes,
    )


def build_export(conn: sqlite3.Connection, horizon: int) -> dict:
    """Assemble the payload the frontend reads."""
    minutes = predict_next(conn)
    minutes_model = not minutes.empty
    projection, strength = project(conn, horizon, minutes)
    if projection.empty:
        return {
            "generated_at": pd.Timestamp.now("UTC").isoformat(),
            "horizon": horizon,
            "players": [],
        }

    players = pd.read_sql(
        """
        SELECT p.id AS player_key, p.web_name, p.code, p.position, p.price,
               p.selected_by_percent, p.status, p.news, t.short_name AS team_short,
               p.penalties_order, p.direct_freekicks_order,
               p.corners_and_indirect_freekicks_order,
               t.code AS team_code, t.name AS team
        FROM players p LEFT JOIN teams t ON t.id = p.team_id
        """,
        conn,
    )

    # Opponents are stored by full name so they can be joined to team quality;
    # the UI wants the three letters that fit in a fixture chip.
    short_names = dict(conn.execute("SELECT name, short_name FROM teams").fetchall())

    totals = (
        projection.groupby("player_key")
        .agg(
            xp=("xp", "sum"),
            xp_goals=("xp_goals", "sum"),
            xp_assists=("xp_assists", "sum"),
            xp_clean_sheet=("xp_clean_sheet", "sum"),
            xp_defensive=("xp_defensive", "sum"),
            xp_appearance=("xp_appearance", "sum"),
            p60=("p60", "first"),
            team_matches=("team_matches", "first"),
            xg90=("xg90", "first"),
            xa90=("xa90", "first"),
            dc90=("dc90", "first"),
            minutes=("minutes", "first"),
            fixtures=("round", "count"),
        )
        .reset_index()
    )

    per_fixture = (
        projection.sort_values(["player_key", "round"])
        .groupby("player_key")
        .apply(
            lambda g: [
                {
                    "round": int(row["round"]),
                    "opponent": short_names.get(row["opponent"], row["opponent"]),
                    "isHome": bool(row["is_home"]),
                    "difficulty": int(row["difficulty"]) if pd.notna(row["difficulty"]) else 3,
                    "xp": round(float(row["xp"]), 2),
                    "cleanSheet": round(float(row["clean_sheet_probability"]), 2),
                }
                for _, row in g.iterrows()
            ],
            include_groups=False,
        )
        .to_dict()
    )

    current = load_current(conn)
    defcon = defcon_record(current)

    # Clean-sheet odds over the horizon, per club, and where that ranks. The
    # fixtures are already in the odds — this is the "Bournemouth are not a
    # great defence, but look who they play" signal, which a season xGC
    # figure alone cannot give.
    team_odds = (
        projection.drop_duplicates(["team", "fixture"])
        .groupby("team")["clean_sheet_probability"]
        .mean()
    )
    team_rank = team_odds.rank(ascending=False, method="min")

    # Did they start their club's most recent match? The single most useful
    # fact about whether someone starts the next one, and the one a human
    # reaches for first — "he played 90 last week" beats any rate.
    started_last = {}
    if not current.empty:
        latest = current.sort_values(["round", "fixture"]).groupby("player_key").last()
        started_last = (latest["minutes"] >= STARTER_MINUTES).to_dict()

    merged = totals.merge(players, on="player_key", how="inner")
    merged = merged[merged["status"] != "u"]  # gone from the league entirely
    merged = merged.sort_values("xp", ascending=False).head(EXPORT_LIMIT)

    quality = strength.set_index("team")
    records = []

    for _, row in merged.sort_values("xp", ascending=False).iterrows():
        team_row = quality.loc[row["team"]] if row["team"] in quality.index else None
        ownership = float(row["selected_by_percent"])

        records.append(
            {
                "id": int(row["player_key"]),
                "code": int(row["code"]),
                "name": row["web_name"],
                "team": row["team_short"],
                "teamCode": int(row["team_code"]) if pd.notna(row["team_code"]) else None,
                "position": row["position"],
                "price": round(float(row["price"]), 1),
                "ownership": round(ownership, 1),
                "status": row["status"],
                "news": row["news"] or "",
                "xp": round(float(row["xp"]), 2),
                "xpPerMatch": round(float(row["xp"]) / max(int(row["fixtures"]), 1), 2),
                "sources": {
                    "appearance": round(float(row["xp_appearance"]), 2),
                    "goals": round(float(row["xp_goals"]), 2),
                    "assists": round(float(row["xp_assists"]), 2),
                    "cleanSheet": round(float(row["xp_clean_sheet"]), 2),
                    "defensive": round(float(row["xp_defensive"]), 2),
                },
                "evidence": {
                    "p60": round(float(row["p60"]), 2),
                    "startedLast": bool(started_last.get(row["player_key"], False)),
                    "teamMatches": int(row["team_matches"]),
                    "xg90": round(float(row["xg90"]), 2),
                    "xa90": round(float(row["xa90"]), 2),
                    "dc90": round(float(row["dc90"]), 1),
                    "minutes": int(row["minutes"]),
                    "teamXg": round(float(team_row["xg"]), 2) if team_row is not None else None,
                    "teamXgc": round(float(team_row["xgc"]), 2) if team_row is not None else None,
                    "unbeaten": int(team_row["unbeaten"]) if team_row is not None else 0,
                    "winless": int(team_row["winless"]) if team_row is not None else 0,
                    "cleanSheetChance": round(float(team_odds.get(row["team"], 0.0)), 2),
                    "cleanSheetRank": int(team_rank.get(row["team"], len(team_rank))),
                    "defconHits": int(defcon.get(row["player_key"], (0, 0))[0]),
                    "defconMatches": int(defcon.get(row["player_key"], (0, 0))[1]),
                    "setPieces": set_pieces(row),
                },
                "band": _band(ownership),
                "fixtures": per_fixture.get(row["player_key"], []),
            }
        )

    return {
        "generated_at": pd.Timestamp.now("UTC").isoformat(),
        "horizon": horizon,
        # Where "chance of playing an hour" came from: the trained minutes
        # model, or the heuristic when the archive was missing.
        "minutesModel": minutes_model,
        "gameweeks": sorted({f["round"] for r in records for f in r["fixtures"]}),
        "players": records,
    }


# First-choice duties, most valuable first, as the frontend names them.
SET_PIECES = (
    ("penalties_order", "penalties"),
    ("direct_freekicks_order", "free kicks"),
    ("corners_and_indirect_freekicks_order", "corners"),
)


def set_pieces(row: pd.Series) -> list[str]:
    """The set pieces a player is first choice for (FPL's order of takers)."""
    return [name for column, name in SET_PIECES if row.get(column) == 1]


def defcon_record(current: pd.DataFrame) -> dict[int, tuple[int, int]]:
    """How often each player has reached his defensive-contribution bar.

    Args:
        current: This season's per-player-per-match rows (load_current).

    Returns:
        Player id to (matches at or over the bar, matches played).
    """
    if current.empty:
        return {}
    played = current[current["minutes"] > 0]
    bar = played["position"].map(DEFCON_THRESHOLD)
    hit = played["defensive_contribution"].fillna(0) >= bar
    counts = hit.groupby(played["player_key"]).agg(["sum", "size"])
    return {int(k): (int(v["sum"]), int(v["size"])) for k, v in counts.iterrows()}


def build_clean_sheets(conn: sqlite3.Connection, horizon: int = CLEAN_SHEET_HORIZON) -> dict:
    """Each club's chance of a clean sheet, and its expected goals, per upcoming fixture.

    The same numbers the Scout scores players with (Poisson on expected goals
    against; the fixture's expected goals for), so a player page, the
    rotation finder and the projection cannot disagree.

    Returns:
        {"generated_at", "teams": {short name: [{round, opponent, isHome, p, goals}]}},
        fixtures in kick-off order, a double gameweek as two entries. `p` is
        the clean-sheet chance, `goals` the club's expected goals.
    """
    projection, _ = project(conn, horizon)
    short_names = dict(conn.execute("SELECT name, short_name FROM teams").fetchall())
    teams: dict[str, list[dict]] = {}

    if not projection.empty:
        fixtures = projection.drop_duplicates(["team", "fixture"]).sort_values(["round", "fixture"])
        for _, row in fixtures.iterrows():
            teams.setdefault(short_names.get(row["team"], row["team"]), []).append(
                {
                    "round": int(row["round"]),
                    "opponent": short_names.get(row["opponent"], row["opponent"]),
                    "isHome": bool(row["is_home"]),
                    "p": round(float(row["clean_sheet_probability"]), 3),
                    "goals": round(float(row["team_goals"]), 2),
                }
            )

    return {"generated_at": pd.Timestamp.now("UTC").isoformat(), "teams": teams}


def _band(ownership: float) -> str:
    """Which shelf a pick sits on: everyone's, few people's, or nobody's."""
    if ownership < DIFFERENTIAL_MAX:
        return "differential"
    if ownership < SPICY_MAX:
        return "spicy"
    return "popular"


def run_export(conn: sqlite3.Connection, horizon: int) -> int:
    """Write scout.json for the frontend."""
    payload = build_export(conn, horizon)
    EXPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    EXPORT_PATH.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    CLEAN_SHEETS_PATH.write_text(json.dumps(build_clean_sheets(conn), indent=1), encoding="utf-8")

    players = payload["players"]
    print(f"\nscout: {len(players):,} players over GW{payload['gameweeks']}")
    print(f"  -> {EXPORT_PATH.relative_to(PROJECT_ROOT)}")
    print(f"  -> {CLEAN_SHEETS_PATH.relative_to(PROJECT_ROOT)}")

    if players:
        print("\n  Top 8 by expected points")
        for player in players[:8]:
            print(
                f"    {player['name']:<16} {player['team']:<4} {player['position']:<4}"
                f" £{player['price']:>4.1f}m  {player['ownership']:>5.1f}%  xP {player['xp']:>5.2f}"
            )

    return 0


def main(argv: list[str] | None = None) -> int:
    """Run the scout. Returns a process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["backtest", "live", "export"])
    parser.add_argument("--horizon", type=int, default=HORIZON, help="Gameweeks to look ahead.")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        if args.mode == "backtest":
            return run_backtest(conn)
        if args.mode == "live":
            return run_live(conn)
        return run_export(conn, args.horizon)


if __name__ == "__main__":
    raise SystemExit(main())
