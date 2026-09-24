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

import pandas as pd

from src.models.lineups import (
    DEFAULT_WEIGHTS,
    POSITIONS,
    deputies,
    evaluate,
    evaluate_replacements,
    last_shape,
    predict_xi,
    start_matrix,
    start_probability,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
EXPORT_PATH = PROJECT_ROOT / "data" / "exports" / "lineups.json"
EVIDENCE_PATH = PROJECT_ROOT / "data" / "exports" / "lineups_evidence.json"

# Seasons with a complete `starts` column (it arrived partway through 2022-23).
EVIDENCE_SEASONS = ("2023-24", "2024-25", "2025-26")

# Below this, a predicted starter is flagged as a risk.
RISK = 0.7

# Above this, a player left out of the eleven is flagged as a possible starter.
PUSHING = 0.35

# A doubtful player with no percentage from FPL.
DOUBTFUL = 0.5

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

    evidence = {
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


def side(team_id: int, rows: pd.DataFrame, players: pd.DataFrame, teams: pd.DataFrame) -> dict:
    """The predicted eleven for one club, with what changed and who is unsure."""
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

    xi = predict_xi(p, positions, last_shape(matrix, positions))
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

    changes = []
    arrivals = [pid for pid in xi if pid not in last_xi]
    for gone in sorted(last_xi - set(xi)):
        if gone not in squad.index:
            continue
        deputy = stand_ins.get(gone)
        same_position = [pid for pid in arrivals if positions[pid] == positions[gone]]
        if deputy is not None and deputy.player in arrivals:
            comes_in, why = (
                deputy.player,
                f"started {deputy.matches} of the matches he missed"
                if deputy.matches > 1
                else "started the last match he missed",
            )
        elif same_position:
            comes_in, why = same_position[0], "next in line in his position"
        else:
            comes_in, why = None, ""
        if comes_in is not None:
            arrivals.remove(comes_in)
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
    shape = last_shape(matrix, positions)
    return {
        "team": team["short_name"],
        "name": team["name"],
        "code": int(team["code"]),
        "shape": "-".join(str(shape[pos]) for pos in POSITIONS[1:]),
        "xi": sorted((card(pid) for pid in xi), key=lambda c: (order[c["position"]], -c["p"])),
        "changes": changes,
        "risks": [card(pid) for pid in xi if p[pid] < RISK],
        "pushing": [
            card(pid)
            for pid in p[~p.index.isin(xi)].sort_values(ascending=False).index
            if p[pid] >= PUSHING
        ],
    }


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

    payload["fixtures"] = [
        {
            "id": int(f.id),
            "kickoff": f.kickoff_time,
            "home": side(int(f.team_h), rows, players, teams),
            "away": side(int(f.team_a), rows, players, teams),
        }
        for f in fixtures.itertuples()
    ]
    return payload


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
            print(f"  {s['team']} {s['shape']}: {', '.join(p['name'] for p in s['xi'])}")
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
