"""The track record: what the site said before each deadline, and what happened.

Two kinds of week, kept apart on purpose:

- **Frozen.** The Scout's shortlist and captain pick as published, copied into
  data/predictions/ by the last export before the deadline and never touched
  again. This is the honest record, and it only exists from the week the
  freezing started.
- **Replay.** Earlier weeks, re-run through the same projection code with only
  the matches played before each one (scripts.scout.replay). Close to what was
  published, not identical: the code has improved since, and the replay
  cannot know which players were flagged injured at the time.

Everything here is pure, so the rules (when to write, which source wins, how
a week is scored) are tested without a database.
"""

from __future__ import annotations

from datetime import datetime

import pandas as pd

from src.models.scout_eval import SHORTLIST


def deadline_of(gameweeks: list[dict], gameweek: int) -> datetime | None:
    """A gameweek's deadline, from gameweeks.json's rows."""
    for row in gameweeks:
        if row.get("id") == gameweek and row.get("deadline_time"):
            return datetime.fromisoformat(str(row["deadline_time"]).replace("Z", "+00:00"))
    return None


def gameweek_to_freeze(scout: dict, gameweeks: list[dict], now: datetime) -> int | None:
    """The gameweek the current scout.json is a prediction for, if its deadline is still ahead.

    The Scout projects from the first unfinished gameweek. Once that week's
    deadline has passed, its projection keeps updating as matches are played
    and is no longer a prediction, so nothing is frozen until the export moves
    on to the next week.
    """
    upcoming = scout.get("gameweeks") or []
    if not upcoming:
        return None
    gameweek = int(upcoming[0])
    deadline = deadline_of(gameweeks, gameweek)
    if deadline is None or not may_write(deadline, now):
        return None
    return gameweek


def freeze_entry(
    scout: dict, captain: dict, gameweek: int, deadline: datetime, now: datetime
) -> dict:
    """What gets written to data/predictions/gw{N}.json.

    Args:
        scout: scout.json's payload.
        captain: captain.json's payload; its top option is the captain pick
            when it is for the same gameweek.
        gameweek: The gameweek being predicted.
        deadline: Its deadline.
        now: When this copy was taken.

    Returns:
        The shortlist (the top SHORTLIST players by expected points in that
        gameweek alone) and the captain pick.
    """
    rows = []
    for player in scout.get("players", []):
        week = [f for f in player.get("fixtures", []) if f.get("round") == gameweek]
        if not week:
            continue
        rows.append(
            {
                "id": int(player["id"]),
                "name": player.get("name", ""),
                "team": player.get("team", ""),
                "position": player.get("position", ""),
                "xp": round(sum(float(f.get("xp", 0.0)) for f in week), 2),
                "p60": (player.get("evidence") or {}).get("p60"),
            }
        )
    rows.sort(key=lambda row: (-row["xp"], row["id"]))

    pick = None
    options = captain.get("options") or []
    if captain.get("gameweek") == gameweek and options:
        top = options[0]
        pick = {"id": int(top["id"]), "name": top.get("name", ""), "xp": top.get("xp")}
    elif rows:
        pick = {"id": rows[0]["id"], "name": rows[0]["name"], "xp": rows[0]["xp"]}

    return {
        "gameweek": gameweek,
        "deadline": deadline.isoformat(),
        "frozenAt": now.isoformat(),
        "minutesModel": bool(scout.get("minutesModel")),
        "shortlist": rows[:SHORTLIST],
        "captain": pick,
    }


def may_write(deadline: datetime, now: datetime) -> bool:
    """A frozen file may be (re)written until its deadline, never after.

    Each export before the deadline replaces the last, so the record holds the
    final word before the deadline, injury news and all, rather than
    whatever was known on the Tuesday.
    """
    return now < deadline


def score_frozen(entry: dict, actual: pd.Series) -> dict[str, float]:
    """The frozen shortlist's mean actual and expected points in its gameweek.

    Anyone who did not feature scores zero, as a manager's pick would.
    """
    ids = [row["id"] for row in entry.get("shortlist", [])]
    if not ids:
        return {}
    points = actual.reindex(ids).fillna(0.0)
    return {
        "scout": float(points.mean()),
        "scout_xp": float(sum(row["xp"] for row in entry["shortlist"]) / len(ids)),
    }


def scout_rows(
    replayed: list[dict], frozen: dict[int, dict], actual: dict[int, pd.Series]
) -> list[dict]:
    """One row per finished gameweek: the shortlist against the alternatives.

    The baselines, the league average and the rank correlation always come
    from the replay, which has the whole pool to rank. The shortlist itself
    comes from the frozen file wherever there is one.
    """
    rows = []
    for result in replayed:
        gameweek = result["round"]
        row = {
            "round": gameweek,
            "source": "replay",
            "scout": result["scout"],
            "scoutXp": result["scout_xp"],
            "pointsSoFar": result.get("points so far"),
            "lastSeason": result.get("last season"),
            "league": result["league"],
            "rho": result["rho"],
        }
        if gameweek in frozen and gameweek in actual:
            scored = score_frozen(frozen[gameweek], actual[gameweek])
            if scored:
                row.update(source="frozen", scout=scored["scout"], scoutXp=scored["scout_xp"])
        rows.append({key: _clean(value) for key, value in row.items()})
    return rows


def captain_rows(
    record: list[dict], frozen: dict[int, dict], actual: dict[int, pd.Series]
) -> list[dict]:
    """The captaincy record, with the frozen pick in place of the replayed one."""
    rows = []
    for week in record:
        row = {**week, "source": "replay"}
        entry = frozen.get(week["round"])
        pick = entry.get("captain") if entry else None
        if pick and week["round"] in actual:
            row.update(
                source="frozen",
                pick=pick["name"],
                pickPoints=int(actual[week["round"]].get(pick["id"], 0)),
            )
        rows.append(row)
    return rows


def summarise(scout: list[dict], captain: list[dict]) -> dict:
    """The headline numbers: season means and head-to-head counts."""
    frozen_weeks = sum(row["source"] == "frozen" for row in scout)
    summary: dict = {"weeks": len(scout), "frozenWeeks": frozen_weeks}
    if scout:
        frame = pd.DataFrame(scout)
        for column in ("scout", "scoutXp", "pointsSoFar", "lastSeason", "league", "rho"):
            summary[column] = _clean(frame[column].mean(skipna=True))
    if captain:
        played = [w for w in captain if w.get("crowdPoints") is not None]
        summary["captainPoints"] = sum(w["pickPoints"] for w in captain)
        summary["crowdPoints"] = sum(w["crowdPoints"] for w in played)
        summary["captainBeatCrowd"] = sum(w["pickPoints"] > w["crowdPoints"] for w in played)
        summary["captainLostToCrowd"] = sum(w["pickPoints"] < w["crowdPoints"] for w in played)
    return summary


def price_summary(price_watch: dict) -> dict | None:
    """The price forecast's walk-forward totals, as price_watch.json reports them."""
    forecast = price_watch.get("forecast")
    if not forecast:
        return None
    keep = ("moves", "caught", "caught_by_pressure", "bands")
    return {
        "nights": forecast.get("nights_tested"),
        "top": forecast.get("top"),
        "rise": {key: forecast.get("rise", {}).get(key) for key in keep},
        "fall": {key: forecast.get("fall", {}).get(key) for key in keep},
    }


def _clean(value: object) -> object:
    """Round floats for the export; NaN becomes null."""
    if isinstance(value, float):
        return None if value != value else round(value, 2)  # noqa: PLR0124 - NaN check
    return value
