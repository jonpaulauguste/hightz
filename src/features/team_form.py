"""Each club's recent record: what it created, what it allowed, what happened.

Expected goals for and against are the steadier half of a team's form — they
describe the chances, which repeat, rather than the finishing, which mostly
does not (see model-log Experiment 4). So every match carries both: the xG
each side created, and the actual score beside it.

The score comes from the fixture result, not from adding up players' goals,
so an own goal counts against the side that conceded it.
"""

from __future__ import annotations

import pandas as pd

# Matches in the recent window. Six is where a team's expected-goals rate
# stops being noise (the same window team strength uses).
RECENT = 6


def match_rows(totals: pd.DataFrame, fixtures: pd.DataFrame) -> pd.DataFrame:
    """One row per team per finished match, with the result from the fixture.

    Args:
        totals: Output of features.teams.match_totals — `fixture`, `team`,
            `round`, `xg` and `xgc`, with `team` the full club name.
        fixtures: Finished fixtures with `fixture`, `kickoff_time`, `home`,
            `away`, `home_short`, `away_short`, `home_score` and `away_score`.

    Returns:
        `team`, `fixture`, `round`, `kickoff_time`, `opponent` (short name),
        `is_home`, `xg`, `xgc`, `goals` and `conceded`, oldest first.
    """
    merged = totals.merge(fixtures, on="fixture", how="inner")
    is_home = merged["team"] == merged["home"]
    frame = pd.DataFrame(
        {
            "team": merged["team"],
            "fixture": merged["fixture"],
            "round": merged["round"],
            "kickoff_time": merged["kickoff_time"],
            "opponent": merged["away_short"].where(is_home, merged["home_short"]),
            "is_home": is_home,
            "xg": merged["xg"],
            "xgc": merged["xgc"],
            "goals": merged["home_score"].where(is_home, merged["away_score"]),
            "conceded": merged["away_score"].where(is_home, merged["home_score"]),
        }
    )
    return frame.sort_values(["kickoff_time", "fixture"]).reset_index(drop=True)


def summarise(rows: pd.DataFrame, recent: int = RECENT) -> dict[str, dict]:
    """Recent matches, per-match averages and league ranks, for every club.

    Ranks are 1 for the best: most xG created, fewest xG allowed. Averages are
    per match, because clubs will have played different numbers.

    Returns:
        Club name -> {"recent": [...], "season": {...}, "window": {...}}.
    """
    if rows.empty:
        return {}

    season = rows.groupby("team").agg(
        played=("fixture", "size"),
        xg=("xg", "mean"),
        xgc=("xgc", "mean"),
        goals=("goals", "mean"),
        conceded=("conceded", "mean"),
        clean_sheets=("conceded", lambda s: int((s == 0).sum())),
    )
    season["rank_xg"] = season["xg"].rank(ascending=False, method="min").astype(int)
    season["rank_xgc"] = season["xgc"].rank(ascending=True, method="min").astype(int)

    summary: dict[str, dict] = {}
    for team, group in rows.groupby("team"):
        last = group.tail(recent)
        stats = season.loc[team]
        summary[team] = {
            "recent": [
                {
                    "round": int(r.round),
                    "opponent": r.opponent,
                    "isHome": bool(r.is_home),
                    "xg": round(float(r.xg), 2),
                    "xgc": round(float(r.xgc), 2),
                    "goals": int(r.goals),
                    "conceded": int(r.conceded),
                }
                for r in last.itertuples()
            ],
            "season": {
                "played": int(stats["played"]),
                "xg": round(float(stats["xg"]), 2),
                "xgc": round(float(stats["xgc"]), 2),
                "goals": round(float(stats["goals"]), 2),
                "conceded": round(float(stats["conceded"]), 2),
                "cleanSheets": int(stats["clean_sheets"]),
                "rankXg": int(stats["rank_xg"]),
                "rankXgc": int(stats["rank_xgc"]),
            },
            "window": {
                "matches": len(last),
                "xg": round(float(last["xg"].mean()), 2),
                "xgc": round(float(last["xgc"].mean()), 2),
            },
        }
    return summary
