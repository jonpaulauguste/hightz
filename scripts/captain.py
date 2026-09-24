"""Captaincy: the five best armband options for the next gameweek.

    python -m scripts.captain evidence   # back-test on past seasons (needs the archive)
    python -m scripts.captain export     # write the frontend's captain.json

Run as a module, not as a path: `src` is only importable from the project root.

The pick is by expected points, because doubling the highest mean is what
maximises a captain's expected return. Haul and blank chances come from
simulating the gameweek (src/models/captain.py) and are there to show the
shape of each option, not to re-rank them.
"""

from __future__ import annotations

import argparse
import json
import logging
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

from scripts.scout import (
    ARCHIVE_QUERY,
    build_projection,
    load_priors,
    load_roster,
    project,
)
from src.features.luck import recorded
from src.features.scout import gameweek_fixtures, load_current
from src.models.captain import HAUL, simulate, summarise
from src.models.scout_eval import MIN_HISTORY, project_gameweek

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DB_PATH = PROJECT_ROOT / "data" / "fpl.db"
EXPORT_PATH = PROJECT_ROOT / "data" / "exports" / "captain.json"
EVIDENCE_PATH = PROJECT_ROOT / "data" / "exports" / "captain_evidence.json"

# Options on the page: five recommended, five more worth a thought.
SHOWN = 10

# Players simulated per gameweek in the back-test's calibration check.
CALIBRATION_POOL = 15

# Calibration bins for predicted haul chance.
HAUL_BINS = [0.0, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 1.0]


def per_player(projection: pd.DataFrame) -> pd.DataFrame:
    """One row per player for the gameweek: expected points summed over fixtures."""
    return projection.groupby("player_key").agg(
        xp=("xp", "sum"), position=("position", "first"), fixtures=("xp", "size")
    )


def run_evidence(conn: sqlite3.Connection) -> int:
    """Back-test the captain pick, and check haul chances are honest."""
    rows = recorded(pd.read_sql(ARCHIVE_QUERY, conn))
    if rows.empty:
        raise SystemExit("No archive to test against — run scripts.import_history first.")

    picks: list[dict] = []
    calibration: list[tuple[float, int]] = []

    for season in sorted(rows["season"].unique()):
        season_rows = rows[rows["season"] == season]
        for gameweek in sorted(season_rows["round"].unique()):
            played = season_rows[season_rows["round"] < gameweek]
            if played["round"].nunique() < MIN_HISTORY:
                continue
            upcoming = season_rows[season_rows["round"] == gameweek]
            projection = project_gameweek(played, upcoming)
            if projection.empty:
                continue

            options = per_player(projection)
            actual = upcoming.groupby("player_key")["total_points"].sum()
            history = played.groupby("player_key").agg(
                total=("total_points", "sum"), selected=("selected", "last")
            )
            pool = options.join(history, how="left")
            pool["actual"] = pool.index.map(actual).fillna(0)

            picks.append(
                {
                    "season": season,
                    "round": int(gameweek),
                    "scout": float(pool.loc[pool["xp"].idxmax(), "actual"]),
                    "most_owned": float(pool.loc[pool["selected"].idxmax(), "actual"]),
                    "top_scorer": float(pool.loc[pool["total"].idxmax(), "actual"]),
                    "best": float(pool["actual"].max()),
                }
            )

            for key in pool.nlargest(CALIBRATION_POOL, "xp").index:
                points = simulate(projection[projection["player_key"] == key])
                calibration.append(
                    (summarise(points)["p_haul"], int(pool.loc[key, "actual"] >= HAUL))
                )

    frame = pd.DataFrame(picks)
    edge = frame["scout"] - frame["most_owned"]
    predicted = pd.DataFrame(calibration, columns=["predicted", "hauled"])
    predicted["bin"] = pd.cut(predicted["predicted"], HAUL_BINS, include_lowest=True)
    bins = predicted.groupby("bin", observed=True).agg(
        predicted=("predicted", "mean"), observed=("hauled", "mean"), n=("hauled", "size")
    )

    evidence = {
        "seasons": sorted(frame["season"].unique().tolist()),
        "gameweeks": len(frame),
        "mean": {
            k: round(float(frame[k].mean()), 2)
            for k in ["scout", "most_owned", "top_scorer", "best"]
        },
        # How often one pick strictly beat the other; the rest were ties.
        # Paired: the same gameweeks, so the week-to-week swing cancels out.
        "edge_over_most_owned": round(float(edge.mean()), 2),
        "edge_se": round(float(edge.std(ddof=1) / np.sqrt(len(edge))), 2),
        "scout_beats_most_owned": _share(frame["scout"] > frame["most_owned"]),
        "most_owned_beats_scout": _share(frame["most_owned"] > frame["scout"]),
        "calibration": [
            {
                "predicted": round(float(r.predicted), 3),
                "observed": round(float(r.observed), 3),
                "n": int(r.n),
            }
            for r in bins.itertuples()
        ],
    }
    EVIDENCE_PATH.write_text(json.dumps(evidence, indent=1), encoding="utf-8")

    seasons = ", ".join(evidence["seasons"])
    print(f"\n{'=' * 72}\nCaptaincy back-test, {seasons}: {len(frame)} gameweeks\n{'=' * 72}")
    labels = {
        "scout": "Scout's top xP",
        "most_owned": "Most-owned player",
        "top_scorer": "Season's top scorer so far",
        "best": "Hindsight (best possible)",
    }
    for key, label in labels.items():
        print(f"  {label:<28} {evidence['mean'][key]:5.2f} points (x2 as captain)")
    print(
        f"\n  Scout pick outscored the most-owned: {evidence['scout_beats_most_owned']:.0%};"
        f" the reverse: {evidence['most_owned_beats_scout']:.0%}"
    )
    print(
        f"  Paired edge over the most-owned: {evidence['edge_over_most_owned']:+.2f}"
        f" ± {evidence['edge_se']:.2f} (SE)"
    )
    print("\n  Haul chance calibration (10+ points):")
    for row in evidence["calibration"]:
        print(
            f"    predicted {row['predicted']:5.1%}   observed {row['observed']:5.1%}"
            f"   n={row['n']}"
        )
    print(f"\n  -> {EVIDENCE_PATH.relative_to(PROJECT_ROOT)}")
    return 0


def _share(mask: pd.Series) -> float:
    """Fraction of gameweeks where `mask` holds, to three places."""
    return round(float(mask.mean()), 3)


def live_record(conn: sqlite3.Connection) -> list[dict]:
    """This season so far: the Scout's captain against the crowd's, gameweek by gameweek.

    Replays the shipped projection before each finished gameweek, exactly as
    `scripts.scout live` does. The crowd's pick is FPL's own most-captained
    player that week.
    """
    current = load_current(conn)
    if current.empty:
        return []

    roster = load_roster(conn)
    prior_totals, prior_strength = load_priors()
    names = dict(conn.execute("SELECT id, web_name FROM players").fetchall())
    weeks = conn.execute(
        "SELECT id, most_captained FROM gameweeks WHERE finished = 1 ORDER BY id"
    ).fetchall()

    record = []
    for gameweek, crowd in weeks:
        played = current[current["round"] < gameweek]
        projection, _ = build_projection(
            played, roster, prior_totals, prior_strength, gameweek_fixtures(conn, gameweek)
        )
        if projection.empty:
            continue
        actual = current[current["round"] == gameweek].groupby("player_key")["total_points"].sum()
        pick = int(per_player(projection)["xp"].idxmax())

        record.append(
            {
                "round": int(gameweek),
                "pick": names.get(pick, str(pick)),
                "pickPoints": int(actual.get(pick, 0)),
                "crowd": names.get(crowd, str(crowd)) if crowd else None,
                "crowdPoints": int(actual.get(crowd, 0)) if crowd else None,
                "best": names.get(int(actual.idxmax()), "") if not actual.empty else None,
                "bestPoints": int(actual.max()) if not actual.empty else None,
            }
        )
    return record


def load_evidence() -> dict:
    """The committed back-test. Fails loudly if it has never been run."""
    if not EVIDENCE_PATH.exists():
        raise SystemExit(
            f"No evidence at {EVIDENCE_PATH}. Generate it locally with the archive loaded:\n"
            "  python -m scripts.captain evidence"
        )
    return json.loads(EVIDENCE_PATH.read_text(encoding="utf-8"))


def build_export(conn: sqlite3.Connection) -> dict:
    """Assemble the payload the frontend reads."""
    evidence = load_evidence()
    projection, _ = project(conn, 1)

    payload = {
        "generated_at": pd.Timestamp.now("UTC").isoformat(),
        "gameweek": None,
        "haulLine": HAUL,
        "options": [],
        "record": live_record(conn),
        "evidence": evidence,
    }
    if projection.empty:
        return payload

    players = pd.read_sql(
        """
        SELECT p.id AS player_key, p.web_name, p.code, p.price,
               p.selected_by_percent, p.status, t.short_name AS team_short,
               t.code AS team_code
        FROM players p LEFT JOIN teams t ON t.id = p.team_id
        """,
        conn,
    ).set_index("player_key")
    short_names = dict(conn.execute("SELECT name, short_name FROM teams").fetchall())

    options = per_player(projection).join(players, how="inner")
    # A doubtful player is not an armband option, whatever his numbers say.
    options = options[options["status"] == "a"].nlargest(SHOWN, "xp")

    records = []
    for key, row in options.iterrows():
        fixtures = projection[projection["player_key"] == key]
        shape = summarise(simulate(fixtures, seed=int(key)))
        first = fixtures.iloc[0]
        records.append(
            {
                "id": int(key),
                "code": int(row["code"]),
                "name": row["web_name"],
                "team": row["team_short"],
                "teamCode": int(row["team_code"]) if pd.notna(row["team_code"]) else None,
                "position": row["position"],
                "price": round(float(row["price"]), 1),
                "ownership": round(float(row["selected_by_percent"]), 1),
                "xp": round(float(row["xp"]), 2),
                "pHaul": round(shape["p_haul"], 3),
                "pBlank": round(shape["p_blank"], 3),
                "p90": round(shape["p90"], 1),
                "fixtures": [
                    {
                        "opponent": short_names.get(f.opponent, f.opponent),
                        "isHome": bool(f.is_home),
                        "difficulty": int(f.difficulty) if pd.notna(f.difficulty) else 3,
                        "teamGoals": round(float(f.team_goals), 2),
                        "cleanSheet": round(float(f.clean_sheet_probability), 2),
                    }
                    for f in fixtures.itertuples()
                ],
                "p60": round(float(first["p60"]), 2),
                "xg90": round(float(first["xg90"]), 2),
                "xa90": round(float(first["xa90"]), 2),
            }
        )

    payload["gameweek"] = int(projection["round"].min())
    payload["options"] = records
    return payload


def run_export(conn: sqlite3.Connection) -> int:
    """Write captain.json for the frontend."""
    payload = build_export(conn)
    EXPORT_PATH.write_text(json.dumps(payload, indent=1), encoding="utf-8")

    print(f"\ncaptain: GW{payload['gameweek']} -> {EXPORT_PATH.relative_to(PROJECT_ROOT)}")
    for i, option in enumerate(payload["options"][:5], start=1):
        opponents = ", ".join(
            f"{f['opponent']} ({'H' if f['isHome'] else 'A'})" for f in option["fixtures"]
        )
        print(
            f"  {i}. {option['name']:<14} {option['team']:<4} v {opponents:<14} "
            f"xP {option['xp']:4.1f}  haul {option['pHaul']:5.1%}  blank {option['pBlank']:5.1%}"
        )
    for week in payload["record"]:
        print(
            f"  GW{week['round']}: Scout {week['pick']} {week['pickPoints']}  "
            f"crowd {week['crowd']} {week['crowdPoints']}  best {week['best']} {week['bestPoints']}"
        )
    return 0


def main(argv: list[str] | None = None) -> int:
    """Run a mode. Returns a process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["evidence", "export"])
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")
    np.seterr(all="ignore")

    if not DB_PATH.exists():
        raise SystemExit(f"No database at {DB_PATH} — run the ingestion pipeline first.")

    with sqlite3.connect(DB_PATH) as conn:
        if args.mode == "evidence":
            return run_evidence(conn)
        return run_export(conn)


if __name__ == "__main__":
    raise SystemExit(main())
