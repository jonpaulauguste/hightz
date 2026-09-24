"""Luck: who is scoring beyond their chances, and who is owed.

    python -m scripts.luck evidence   # test the claim on past seasons (needs the archive)
    python -m scripts.luck export     # write the frontend's luck.json

Run as a module, not as a path: `src` is only importable from the project root.

`evidence` runs locally, against the imported archive, and writes a small file
that is committed — the same arrangement as the scout's priors, and for the
same reason: the scheduled runner has no archive, and the page's claims should
not change because of where it was built.
"""

from __future__ import annotations

import argparse
import json
import logging
import sqlite3
from pathlib import Path

import pandas as pd

from src.features.luck import (
    MIN_MINUTES,
    assist_ratio,
    last_rounds,
    player_returns,
    recorded,
    team_defence,
    team_matches,
)
from src.models.luck_evidence import WINDOW, build_evidence

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
EXPORT_PATH = PROJECT_ROOT / "data" / "exports" / "luck.json"
EVIDENCE_PATH = PROJECT_ROOT / "data" / "exports" / "luck_evidence.json"
# Every outfield player's numbers, for player pages. luck.json carries only
# the lists the luck page shows, and that page ships it to the browser.
PLAYERS_PATH = PROJECT_ROOT / "data" / "exports" / "player_luck.json"

# Players per position on each side of the ledger. The page's "all positions"
# view is always a subset of these, so nothing else needs shipping.
PER_POSITION = 10

# Keepers are excluded from the player lists: their points come from saves and
# clean sheets, and the handful of keeper goals in a season is not a pattern.
OUTFIELD = ("DEF", "MID", "FWD")

# The conventional line for "would rarely happen by chance".
UNUSUAL = 0.05

ARCHIVE_QUERY = """
    SELECT season, element AS player_key, position, team, fixture, round, minutes,
           total_points, goals_scored, assists, goals_conceded,
           expected_goals, expected_assists
    FROM player_gameweek_history
    WHERE position IN ('GKP', 'DEF', 'MID', 'FWD')
"""

# The team each row played for *in that match*, taken from the fixture rather
# than the players table — which knows only where a player is now, and would
# put a summer signing's early matches on the wrong side.
CURRENT_QUERY = """
    SELECT g.player_id AS player_key, p.position, g.fixture_id AS fixture, g.round,
           g.minutes, g.total_points, g.goals_scored, g.assists, g.goals_conceded,
           g.expected_goals, g.expected_assists,
           CASE WHEN g.was_home = 1 THEN f.team_h ELSE f.team_a END AS team_id
    FROM player_gameweeks g
    JOIN players p ON p.id = g.player_id
    JOIN fixtures f ON f.id = g.fixture_id
    JOIN gameweeks w ON w.id = g.round
    WHERE w.finished = 1 AND p.position IN ('GKP', 'DEF', 'MID', 'FWD')
"""


def run_evidence(conn: sqlite3.Connection) -> int:
    """Test the luck page's claim on every recorded past season and save the result."""
    history = pd.read_sql(ARCHIVE_QUERY, conn)
    if history.empty:
        raise SystemExit("No archive to test against — run scripts.import_history first.")

    kept = recorded(history)
    dropped = len(history) - len(kept)
    ratio = assist_ratio(kept)
    evidence = build_evidence(kept, ratio)

    EVIDENCE_PATH.write_text(json.dumps(evidence.to_dict(), indent=1), encoding="utf-8")

    print(f"\n{'=' * 78}\nDoes luck run out? {', '.join(evidence.seasons)}\n{'=' * 78}")
    print(f"Rows without xG recorded, dropped:   {dropped:,}")
    print(f"FPL assists per xA:                  {ratio:.3f}")
    print(f"Player window pairs ({WINDOW} GWs -> {WINDOW} GWs):  {evidence.pairs:,}")
    print(f"corr(points/90, next points/90):     {evidence.corr_actual:.3f}")
    print(f"corr(xPoints/90, next points/90):    {evidence.corr_expected:.3f}")
    print(f"corr(gap/90, next gap/90):           {evidence.persistence:.3f}")
    print(
        f"carry-over of the gap:               {evidence.carry_over:.0%}"
        f"  (gap coef {evidence.gap_coef:+.3f} ± {evidence.gap_se:.3f} SE,"
        f" xPts coef {evidence.xpts_coef:.3f})"
    )
    print(f"\nTeam window pairs:                   {evidence.team_pairs:,}")
    print(f"corr(CS rate, next CS rate):         {evidence.team_corr_actual:.3f}")
    print(f"corr(expected CS rate, next):        {evidence.team_corr_expected:.3f}")
    print(f"corr(CS gap, next CS gap):           {evidence.team_persistence:.3f}")
    print("\nBy decile of gap per 90:")
    print(pd.DataFrame(evidence.deciles).round(2).to_string(index=False))
    print(f"\n  -> {EVIDENCE_PATH.relative_to(PROJECT_ROOT)}")
    return 0


def load_evidence() -> dict:
    """The committed history test. Fails loudly if it has never been run."""
    if not EVIDENCE_PATH.exists():
        raise SystemExit(
            f"No evidence at {EVIDENCE_PATH}. The luck page quotes it and calibrates\n"
            "assists from it. Generate it locally with the archive loaded:\n"
            "  python -m scripts.luck evidence"
        )
    return json.loads(EVIDENCE_PATH.read_text(encoding="utf-8"))


def build_window(
    rows: pd.DataFrame, players: pd.DataFrame, teams: pd.DataFrame, ratio: float, key: str
) -> dict:
    """One view of the page: player lists and the team table over `rows`."""
    returns = player_returns(rows, ratio)
    returns = returns[(returns["minutes"] >= MIN_MINUTES) & returns["position"].isin(OUTFIELD)]
    # The tail in the direction the player has actually gone.
    returns = returns.assign(p=returns["p_over"].where(returns["gap"] > 0, returns["p_under"]))

    shortlist = pd.concat(
        [group.nlargest(PER_POSITION, "gap") for _, group in returns.groupby("position")]
        + [group.nsmallest(PER_POSITION, "gap") for _, group in returns.groupby("position")]
    ).drop_duplicates("player_key")

    merged = shortlist.merge(players, on="player_key", how="inner").sort_values("gap")

    defence = team_defence(team_matches(rows)).merge(teams, on="team", how="left")
    defence = defence.assign(p=defence["p_over"].where(defence["gap"] > 0, defence["p_under"]))

    rounds = sorted(rows["round"].unique())
    return {
        "key": key,
        "from": int(rounds[0]),
        "to": int(rounds[-1]),
        "gameweeks": len(rounds),
        "qualifying": len(returns),
        "unusualOver": int(((returns["gap"] > 0) & (returns["p_over"] < UNUSUAL)).sum()),
        "unusualUnder": int(((returns["gap"] < 0) & (returns["p_under"] < UNUSUAL)).sum()),
        "players": [
            {
                "id": int(r.player_key),
                "code": int(r.code),
                "name": r.web_name,
                "team": r.team_short,
                "teamCode": int(r.team_code) if pd.notna(r.team_code) else None,
                "position": r.position,
                "price": round(float(r.price), 1),
                "ownership": round(float(r.selected_by_percent), 1),
                "minutes": int(r.minutes),
                "goals": int(r.goals),
                "xg": round(float(r.xg), 2),
                "assists": int(r.assists),
                "xa": round(float(r.xa), 2),
                "xaFpl": round(float(r.xa_fpl), 2),
                "points": int(r.points),
                "xPoints": round(float(r.x_points), 1),
                "gap": round(float(r.gap), 1),
                "p": round(float(r.p), 4),
            }
            for r in merged.itertuples()
        ],
        "teams": [
            {
                "team": r.short_name,
                "name": r.team,
                "code": int(r.code),
                "played": int(r.played),
                "cleanSheets": int(r.clean_sheets),
                "xCleanSheets": round(float(r.x_clean_sheets), 2),
                "gap": round(float(r.gap), 2),
                "conceded": int(r.conceded),
                "xgc": round(float(r.xgc), 2),
                "xgcPerMatch": round(float(r.xgc_per_match), 2),
                "concededPerMatch": round(float(r.conceded_per_match), 2),
                "rankXgc": int(r.rank_xgc),
                "rankCleanSheets": int(r.rank_clean_sheets),
                "rankConceded": int(r.rank_conceded),
                "p": round(float(r.p), 4),
            }
            for r in defence.sort_values("gap", ascending=False).itertuples()
        ],
    }


def all_players(rows: pd.DataFrame, ratio: float) -> dict[int, dict]:
    """Season-to-date attacking returns against chances, for every outfield player."""
    returns = player_returns(rows, ratio)
    returns = returns[returns["position"].isin(OUTFIELD)]
    return {
        int(r.player_key): {
            "minutes": int(r.minutes),
            "goals": int(r.goals),
            "xg": round(float(r.xg), 2),
            "assists": int(r.assists),
            "xa": round(float(r.xa), 2),
            "xaFpl": round(float(r.xa_fpl), 2),
            "points": int(r.points),
            "xPoints": round(float(r.x_points), 1),
            "gap": round(float(r.gap), 1),
            # The tail in the direction he has actually gone.
            "p": round(float(r.p_over if r.gap > 0 else r.p_under), 4),
        }
        for r in returns.itertuples()
    }


def build_export(conn: sqlite3.Connection) -> dict:
    """Assemble the payload the frontend reads."""
    evidence = load_evidence()
    ratio = float(evidence["assist_ratio"])

    teams = pd.read_sql("SELECT id AS team_id, name AS team, short_name, code FROM teams", conn)
    rows = pd.read_sql(CURRENT_QUERY, conn).merge(teams[["team_id", "team"]], on="team_id")

    players = pd.read_sql(
        """
        SELECT p.id AS player_key, p.web_name, p.code, p.price, p.selected_by_percent,
               t.short_name AS team_short, t.code AS team_code
        FROM players p LEFT JOIN teams t ON t.id = p.team_id
        """,
        conn,
    )

    payload = {
        "generated_at": pd.Timestamp.now("UTC").isoformat(),
        "minMinutes": MIN_MINUTES,
        "assistRatio": round(ratio, 2),
        "recentWindow": WINDOW,
        "windows": [],
        "evidence": evidence,
    }
    if rows.empty:
        return payload

    team_info = teams.drop(columns=["team_id"])
    payload["windows"] = [
        build_window(rows, players, team_info, ratio, "season"),
        build_window(last_rounds(rows, WINDOW), players, team_info, ratio, "recent"),
    ]
    return payload


def run_export(conn: sqlite3.Connection) -> int:
    """Write luck.json for the frontend."""
    payload = build_export(conn)
    EXPORT_PATH.write_text(json.dumps(payload, indent=1), encoding="utf-8")

    teams = pd.read_sql("SELECT id AS team_id, name AS team FROM teams", conn)
    rows = pd.read_sql(CURRENT_QUERY, conn).merge(teams, on="team_id")
    everyone = all_players(rows, float(payload["assistRatio"])) if not rows.empty else {}
    PLAYERS_PATH.write_text(json.dumps(everyone, separators=(",", ":")), encoding="utf-8")
    print(f"luck: {len(everyone)} players -> {PLAYERS_PATH.relative_to(PROJECT_ROOT)}")

    print(f"\nluck: {len(payload['windows'])} window(s) -> {EXPORT_PATH.relative_to(PROJECT_ROOT)}")
    for window in payload["windows"]:
        players = window["players"]
        print(
            f"\n  {window['key']}: GW{window['from']}-{window['to']}, "
            f"{window['qualifying']} players with {MIN_MINUTES}+ minutes, "
            f"{window['unusualOver']} unusually lucky, {window['unusualUnder']} unusually unlucky"
        )
        for label, pick in (("luckiest", players[-3:][::-1]), ("unluckiest", players[:3])):
            names = ", ".join(f"{p['name']} {p['gap']:+.1f}" for p in pick)
            print(f"    {label:<11} {names}")
        top = window["teams"][0]
        print(
            f"    clean sheets: {top['name']} kept {top['cleanSheets']} "
            f"from {top['xCleanSheets']:.1f} expected, {top['rankXgc']} for xGC"
        )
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
        if args.mode == "evidence":
            return run_evidence(conn)
        return run_export(conn)


if __name__ == "__main__":
    raise SystemExit(main())
