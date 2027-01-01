"""Predicted lineups for the next gameweek, both sides of every fixture.

    python -m scripts.lineups evidence   # back-test on past seasons (needs the archive)
    python -m scripts.lineups export     # write the frontend's lineups.json

Run as a module, not as a path: `src` is only importable from the project root.

FPL's injury flags are what the back-test cannot see — the archive does not
keep them — and they are most of what makes a lineup prediction useful in the
week it is made. So the live prediction is the back-tested one with each
player's start probability multiplied by his chance of being available.
"""

from __future__ import annotations

import argparse
import json
import logging
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

from scripts.scout import project
from src.features.luck import recorded, team_matches
from src.ingestion.match_lineups import (
    PAST_DIR,
    STORE_DIR,
    load_store,
    past_positions,
    season_label,
)
from src.models.formation import (
    DEFAULT_FORMATION,
    assign,
    backtest,
    formation_history,
    player_slots,
    predict_formation,
    role_fit,
    slots,
)
from src.models.lineups import (
    DEFAULT_WEIGHTS,
    POSITIONS,
    deputies,
    evaluate,
    evaluate_replacements,
    start_matrix,
    start_probability,
)
from src.models.match import match_odds
from src.models.scout_eval import MIN_HISTORY, project_gameweek

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
EXPORT_PATH = PROJECT_ROOT / "data" / "exports" / "lineups.json"
EVIDENCE_PATH = PROJECT_ROOT / "data" / "exports" / "lineups_evidence.json"

# Seasons with a complete `starts` column (it arrived partway through 2022-23).
EVIDENCE_SEASONS = ("2023-24", "2024-25", "2025-26")

# Real formations: tuned on the first season, checked once on the second.
FORMATION_SEASONS = ("2025-26", "2026-27")
PLAYERS_PATH = PROJECT_ROOT / "data" / "exports" / "players.json"

# Below this, a predicted starter is flagged as a risk.
RISK = 0.7

# Above this, a player left out of the eleven is flagged as a possible starter.
PUSHING = 0.35

# Start chance of a player who is ruled out: below everyone who is fit, so he is
# only ever picked to make up an eleven.
RULED_OUT = -1.0

# A doubtful player with no percentage from FPL.
DOUBTFUL = 0.5

# FPL picks shown per side of a fixture.
PICKS = 3

# Everything the scout's projection needs, plus goals conceded for results.
ODDS_QUERY = """
    SELECT season, element AS player_key, position, team, round, fixture, minutes,
           was_home, expected_goals, expected_assists, defensive_contribution,
           saves, bonus, goals_scored, goals_conceded, total_points, selected
    FROM player_gameweek_history
    WHERE season IN ({seasons}) AND position IN ('GKP', 'DEF', 'MID', 'FWD')
"""

# Clean-sheet calibration bins.
CS_BINS = [0.0, 0.2, 0.3, 0.4, 0.5, 1.0]

# The match-time club comes from the fixture, never from where a player is now
# (see load_current in src/features/scout.py for why that matters).
CURRENT_QUERY = """
    SELECT g.player_id AS player_key, g.fixture_id AS fixture, g.round, g.starts,
           CASE WHEN g.was_home = 1 THEN f.team_h ELSE f.team_a END AS team_id
    FROM player_gameweeks g
    JOIN fixtures f ON f.id = g.fixture_id
    JOIN gameweeks w ON w.id = g.round
    WHERE w.finished = 1
"""


def availability(status: str, chance: float | None) -> float:
    """Chance a player is available, from FPL's flag and percentage."""
    if pd.notna(chance):
        return float(chance) / 100
    if status == "a":
        return 1.0
    if status == "d":
        return DOUBTFUL
    return 0.0


def run_evidence(conn: sqlite3.Connection) -> int:
    """Back-test the eleven and the stand-ins on complete past seasons."""
    placeholders = ",".join("?" * len(EVIDENCE_SEASONS))
    rows = pd.read_sql(
        f"""
        SELECT season, team, fixture, round, element AS player_key, position, starts
        FROM player_gameweek_history
        WHERE season IN ({placeholders}) AND position IN ('GKP', 'DEF', 'MID', 'FWD')
        """,
        conn,
        params=EVIDENCE_SEASONS,
    )
    if rows.empty:
        raise SystemExit("No archive to test against — run scripts.import_history first.")

    history = recorded(
        pd.read_sql(ODDS_QUERY.format(seasons=placeholders), conn, params=EVIDENCE_SEASONS)
    )

    tuned, holdout = FORMATION_SEASONS
    past = load_store(PAST_DIR / f"{tuned}.json")
    if not past:
        raise SystemExit(
            f"No {tuned} lineups — run src.ingestion.match_lineups --season {tuned} first."
        )
    current = pd.DataFrame(json.loads(PLAYERS_PATH.read_text(encoding="utf-8")))

    evidence = {
        "formations": {
            tuned: formation_evidence(past, past_positions(tuned)),
            holdout: formation_evidence(
                load_store(STORE_DIR / f"{holdout}.json"), current.set_index("code")["position"]
            ),
        },
        "odds": odds_evidence(history),
        "seasons": list(EVIDENCE_SEASONS),
        "xi": round(evaluate(rows, DEFAULT_WEIGHTS), 4),
        "xiLastMatch": round(evaluate(rows, (1.0,)), 4),
        **{
            k: (round(v, 4) if isinstance(v, float) else v)
            for k, v in evaluate_replacements(rows).items()
        },
    }
    EVIDENCE_PATH.write_text(json.dumps(evidence, indent=1), encoding="utf-8")
    print(json.dumps(evidence, indent=1))
    return 0


def formation_evidence(matches: list[dict], positions: pd.Series) -> dict:
    """Score the published eleven and formation on one season of real lineups.

    `xi` is measured against the older position-count method on the same
    matches. It picks the same men whenever everyone is fit, which is why the
    three-season `xi` in the same file, which needs no formations, still describes it.
    The `TeamNews` pair tells both methods who is out and scores them again.
    """
    blind = backtest(matches, positions)
    told = backtest(matches, positions, absences_known=True)
    return {
        "matches": blind.matches,
        "xi": round(blind.xi, 4),
        "xiOld": round(blind.xi_old, 4),
        "formation": round(blind.formation, 4),
        "formationLast": round(blind.formation_last, 4),
        "role": round(blind.role, 4),
        "xiTeamNews": round(told.xi, 4),
        "xiOldTeamNews": round(told.xi_old, 4),
    }


def odds_evidence(history: pd.DataFrame) -> dict:
    """Back-test the match odds: each fixture predicted from the matches before it.

    Scored with the Brier score (the mean squared error of the three outcome
    probabilities) against the naive forecast — the home, draw and away rates
    of the same matches — and with how often predicted clean sheets came off.
    """
    rows: list[dict] = []
    for _season, season_rows in history.groupby("season"):
        conceded = team_matches(season_rows).set_index(["fixture", "team"])["conceded"]
        sides = season_rows.drop_duplicates(["fixture", "team"])
        home_of = sides[sides["was_home"] == 1].set_index("fixture")["team"]
        away_of = sides[sides["was_home"] == 0].set_index("fixture")["team"]
        result = {}
        for fixture, home in home_of.items():
            away = away_of.get(fixture)
            if away is None or (fixture, home) not in conceded or (fixture, away) not in conceded:
                continue
            round_ = int(season_rows.loc[season_rows["fixture"] == fixture, "round"].iloc[0])
            # Home goals are what the away side conceded, own goals included.
            result[(round_, home, away)] = (conceded[(fixture, away)], conceded[(fixture, home)])

        for gameweek in sorted(season_rows["round"].unique()):
            played = season_rows[season_rows["round"] < gameweek]
            if played["round"].nunique() < MIN_HISTORY:
                continue
            projection = project_gameweek(played, season_rows[season_rows["round"] == gameweek])
            if projection.empty:
                continue
            homes = projection[projection["is_home"] == 1].drop_duplicates(["team", "opponent"])
            for match in homes.itertuples():
                goals = result.get((int(gameweek), match.team, match.opponent))
                if goals is None:
                    continue
                odds = match_odds(float(match.team_goals), float(match.opponent_goals))
                home_goals, away_goals = goals
                rows.append(
                    {
                        "p": (odds["home_win"], odds["draw"], odds["away_win"]),
                        "o": (
                            float(home_goals > away_goals),
                            float(home_goals == away_goals),
                            float(home_goals < away_goals),
                        ),
                        "cs": (odds["home_clean_sheet"], odds["away_clean_sheet"]),
                        "cs_o": (float(away_goals == 0), float(home_goals == 0)),
                    }
                )

    p = np.array([r["p"] for r in rows])
    o = np.array([r["o"] for r in rows])
    base = np.tile(o.mean(axis=0), (len(o), 1))
    brier = float(((p - o) ** 2).sum(axis=1).mean())
    brier_base = float(((base - o) ** 2).sum(axis=1).mean())

    cs_p = np.array([r["cs"] for r in rows]).ravel()
    cs_o = np.array([r["cs_o"] for r in rows]).ravel()
    bins = pd.cut(pd.Series(cs_p), CS_BINS, include_lowest=True)
    calibration = (
        pd.DataFrame({"p": cs_p, "o": cs_o, "bin": bins})
        .groupby("bin", observed=True)
        .agg(predicted=("p", "mean"), observed=("o", "mean"), n=("o", "size"))
    )

    return {
        "matches": len(rows),
        "brier": round(brier, 4),
        "brierBaseline": round(brier_base, 4),
        "skill": round(1 - brier / brier_base, 4),
        "drawPredicted": round(float(p[:, 1].mean()), 4),
        "drawObserved": round(float(o[:, 1].mean()), 4),
        "cleanSheetPredicted": round(float(cs_p.mean()), 4),
        "cleanSheetObserved": round(float(cs_o.mean()), 4),
        "cleanSheetCalibration": [
            {
                "predicted": round(float(r.predicted), 3),
                "observed": round(float(r.observed), 3),
                "n": int(r.n),
            }
            for r in calibration.itertuples()
        ],
    }


def side(
    team_id: int,
    rows: pd.DataFrame,
    players: pd.DataFrame,
    teams: pd.DataFrame,
    matches: list[dict],
) -> dict:
    """The predicted eleven for one club, with what changed and who is unsure.

    Args:
        team_id: The club.
        rows: This season's starts, as `CURRENT_QUERY` returns them.
        players: Every player by id.
        teams: Every club by id.
        matches: This season's real lineups, oldest first.
    """
    squad = players[players["team_id"] == team_id]
    squad = squad[squad["status"] != "u"]  # gone from the league
    positions = squad["position"]

    history = rows[(rows["team_id"] == team_id) & rows["player_key"].isin(squad.index)]
    matrix = start_matrix(history).reindex(columns=squad.index, fill_value=0)
    history_p = start_probability(matrix).reindex(squad.index).fillna(0)
    available = squad.apply(
        lambda p: availability(p["status"], p["chance_of_playing_next_round"]), axis=1
    )
    p = (history_p * available).round(2)

    # Formations are the club's, roles are the player's: they follow him here.
    by_code = player_slots(matches)
    past = {pid: by_code.get(int(code), []) for pid, code in squad["code"].items()}
    known = predict_formation(formation_history(matches, int(teams.loc[team_id, "code"])))
    formation = known or DEFAULT_FORMATION
    lines = assign(p.where(available > 0, RULED_OUT), positions, past, formation)
    xi = [pid for line in lines for pid in line]
    slot_of = dict(zip(xi, slots(formation), strict=True))
    last_xi = set(matrix.columns[matrix.iloc[-1] > 0]) if not matrix.empty else set()
    stand_ins = deputies(matrix, positions)

    def card(pid: int) -> dict:
        player = squad.loc[pid]
        return {
            "id": int(pid),
            "name": player["web_name"],
            "code": int(player["code"]),
            "position": player["position"],
            "p": float(p[pid]),
            "flag": player["status"] != "a",
            "news": player["news"] or "",
        }

    arrivals = [pid for pid in xi if pid not in last_xi]
    missing = [pid for pid in sorted(last_xi - set(xi)) if pid in squad.index]

    def nearest(gone: int, candidates: list[int]) -> int:
        """The candidate whose place is most like the one this player has left."""
        fit = role_fit(past[gone], positions[gone], [slot_of[pid] for pid in candidates])
        return candidates[fit.argmax()]

    replaced: dict[int, tuple[int, str]] = {}
    for gone in missing:
        deputy = stand_ins.get(gone)
        same_position = [pid for pid in arrivals if positions[pid] == positions[gone]]
        if deputy is not None and deputy.player in arrivals:
            why = (
                f"started {deputy.matches} of the matches he missed"
                if deputy.matches > 1
                else "started the last match he missed"
            )
            replaced[gone] = (deputy.player, why)
        elif same_position:
            replaced[gone] = (nearest(gone, same_position), "next in line in his position")
        else:
            continue
        arrivals.remove(replaced[gone][0])
    # A real formation can swap a midfielder for a defender. Those pairs come
    # last, so they never take somebody's like-for-like replacement.
    for gone in missing:
        if gone not in replaced and arrivals:
            replaced[gone] = (nearest(gone, arrivals), "comes in after a reshuffle")
            arrivals.remove(replaced[gone][0])

    changes = []
    for gone in missing:
        comes_in, why = replaced.get(gone, (None, ""))
        changes.append(
            {
                "out": card(gone),
                "reason": squad.loc[gone, "news"]
                or ("flagged" if available[gone] < 1 else "rotation"),
                "in": card(comes_in) if comes_in is not None else None,
                "why": why,
            }
        )

    order = {pos: i for i, pos in enumerate(POSITIONS)}
    team = teams.loc[team_id]
    return {
        "team": team["short_name"],
        "name": team["name"],
        "code": int(team["code"]),
        "formation": formation,
        "formationKnown": known is not None,
        "lines": [[int(pid) for pid in line] for line in lines],
        "xi": sorted(
            (card(pid) | {"role": slot_of[pid].role} for pid in xi),
            key=lambda c: (order[c["position"]], -c["p"]),
        ),
        "changes": changes,
        "risks": [card(pid) for pid in xi if p[pid] < RISK],
        "pushing": [
            card(pid)
            for pid in p[~p.index.isin(xi)].sort_values(ascending=False).index
            if p[pid] >= PUSHING
        ],
    }


def stored_matches(conn: sqlite3.Connection) -> list[dict]:
    """This season's real lineups, or none if they have not been fetched yet."""
    (first,) = conn.execute("SELECT MIN(kickoff_time) FROM fixtures").fetchone()
    path = STORE_DIR / f"{season_label(first)}.json"
    matches = load_store(path)
    if not matches:
        logger.warning("no lineups in %s: every side gets %s", path, DEFAULT_FORMATION)
    return matches


def build_export(conn: sqlite3.Connection) -> dict:
    """Every fixture in the next gameweek, both sides predicted."""
    next_gw = conn.execute("SELECT id FROM gameweeks WHERE is_next = 1").fetchone()
    evidence = (
        json.loads(EVIDENCE_PATH.read_text(encoding="utf-8")) if EVIDENCE_PATH.exists() else {}
    )
    payload = {
        "generated_at": pd.Timestamp.now("UTC").isoformat(),
        "gameweek": next_gw[0] if next_gw else None,
        "evidence": evidence,
        "fixtures": [],
    }
    if next_gw is None:
        return payload

    rows = pd.read_sql(CURRENT_QUERY, conn)
    players = pd.read_sql(
        """
        SELECT id, web_name, code, team_id, position, status, chance_of_playing_next_round, news
        FROM players WHERE position IN ('GKP', 'DEF', 'MID', 'FWD')
        """,
        conn,
    ).set_index("id")
    teams = pd.read_sql("SELECT id, name, short_name, code FROM teams", conn).set_index("id")
    fixtures = pd.read_sql(
        """
        SELECT id, kickoff_time, team_h, team_a FROM fixtures
        WHERE event = ? ORDER BY kickoff_time, id
        """,
        conn,
        params=(next_gw[0],),
    )
    projection, _ = project(conn, 1)
    matches = stored_matches(conn)

    payload["fixtures"] = []
    for f in fixtures.itertuples():
        home = side(int(f.team_h), rows, players, teams, matches)
        away = side(int(f.team_a), rows, players, teams, matches)
        in_match = projection[projection["fixture"] == f.id]
        home["picks"] = picks(in_match, teams.loc[int(f.team_h), "name"], players)
        away["picks"] = picks(in_match, teams.loc[int(f.team_a), "name"], players)
        payload["fixtures"].append(
            {
                "id": int(f.id),
                "kickoff": f.kickoff_time,
                "home": home,
                "away": away,
                "odds": fixture_odds(in_match, teams.loc[int(f.team_h), "name"]),
            }
        )
    return payload


def fixture_odds(in_match: pd.DataFrame, home_name: str) -> dict | None:
    """Odds for one fixture from the scout's expected goals for each side."""
    home_rows = in_match[in_match["team"] == home_name]
    if home_rows.empty:
        return None
    first = home_rows.iloc[0]
    home_goals, away_goals = float(first["team_goals"]), float(first["opponent_goals"])
    odds = match_odds(home_goals, away_goals)
    return {
        "homeGoals": round(home_goals, 2),
        "awayGoals": round(away_goals, 2),
        "homeWin": round(odds["home_win"], 3),
        "draw": round(odds["draw"], 3),
        "awayWin": round(odds["away_win"], 3),
        "homeCleanSheet": round(odds["home_clean_sheet"], 3),
        "awayCleanSheet": round(odds["away_clean_sheet"], 3),
        "btts": round(odds["btts"], 3),
        "scores": [{"home": h, "away": a, "p": round(p, 3)} for h, a, p in odds["scores"]],
    }


def picks(in_match: pd.DataFrame, team_name: str, players: pd.DataFrame) -> list[dict]:
    """The side's best FPL picks for this match, by the scout's expected points."""
    side_rows = in_match[in_match["team"] == team_name].nlargest(PICKS, "xp")
    return [
        {
            "id": int(r.player_key),
            "name": players.loc[r.player_key, "web_name"] if r.player_key in players.index else "",
            "code": int(players.loc[r.player_key, "code"]) if r.player_key in players.index else 0,
            "position": r.position,
            "xp": round(float(r.xp), 1),
        }
        for r in side_rows.itertuples()
    ]


def run_export(conn: sqlite3.Connection) -> int:
    """Write lineups.json for the frontend."""
    payload = build_export(conn)
    EXPORT_PATH.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    print(
        f"\nlineups: GW{payload['gameweek']}, {len(payload['fixtures'])} fixtures"
        f" -> {EXPORT_PATH.relative_to(PROJECT_ROOT)}"
    )
    for fixture in payload["fixtures"][:3]:
        for key in ("home", "away"):
            s = fixture[key]
            changes = "; ".join(
                f"{c['out']['name']} out ({c['reason'][:30]})"
                f" -> {c['in']['name'] if c['in'] else '?'}"
                for c in s["changes"]
            )
            print(f"  {s['team']} {s['formation']}: {', '.join(p['name'] for p in s['xi'])}")
            if changes:
                print(f"      changes: {changes}")
    return 0


def main(argv: list[str] | None = None) -> int:
    """Run a mode. Returns a process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["evidence", "export"])
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")
    with sqlite3.connect(DB_PATH) as conn:
        return run_evidence(conn) if args.mode == "evidence" else run_export(conn)


if __name__ == "__main__":
    raise SystemExit(main())
