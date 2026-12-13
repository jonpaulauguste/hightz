"""The track record's rules: when a prediction is frozen, and which source wins.

A record that could be rewritten after the fact would be worthless, so the
deadline rule is pinned here, along with the rule that a frozen week always
replaces its replay.
"""

import json
from datetime import UTC, datetime

import pandas as pd

import scripts.track_record as script
from src.features.track_record import (
    captain_rows,
    freeze_entry,
    gameweek_to_freeze,
    may_write,
    price_summary,
    score_frozen,
    scout_rows,
    summarise,
)

DEADLINE = datetime(2026, 12, 12, 13, 30, tzinfo=UTC)
BEFORE = datetime(2026, 12, 11, tzinfo=UTC)
AFTER = datetime(2026, 12, 12, 14, tzinfo=UTC)
GAMEWEEKS = [{"id": 15, "deadline_time": "2026-12-12T13:30:00Z"}]


def player(pid, xp, round_=15, name=None):
    return {
        "id": pid,
        "name": name or f"P{pid}",
        "team": "AAA",
        "position": "MID",
        "evidence": {"p60": 0.9},
        "fixtures": [{"round": round_, "xp": xp}, {"round": round_ + 1, "xp": 99.0}],
    }


SCOUT = {"gameweeks": [15, 16], "minutesModel": True, "players": [player(1, 3.0), player(2, 6.0)]}


def test_freezes_only_before_the_deadline():
    assert gameweek_to_freeze(SCOUT, GAMEWEEKS, BEFORE) == 15
    assert gameweek_to_freeze(SCOUT, GAMEWEEKS, AFTER) is None
    assert gameweek_to_freeze(SCOUT, GAMEWEEKS, DEADLINE) is None  # the deadline itself is too late
    assert may_write(DEADLINE, BEFORE) and not may_write(DEADLINE, DEADLINE)


def test_nothing_to_freeze_without_a_known_deadline():
    assert gameweek_to_freeze(SCOUT, [], BEFORE) is None
    assert gameweek_to_freeze({"gameweeks": []}, GAMEWEEKS, BEFORE) is None


def test_the_shortlist_ranks_that_gameweek_alone():
    """Next week's 99 points must not leak into this week's ranking."""
    entry = freeze_entry(SCOUT, {}, 15, DEADLINE, BEFORE)

    assert [row["id"] for row in entry["shortlist"]] == [2, 1]
    assert entry["shortlist"][0]["xp"] == 6.0
    assert entry["captain"] == {"id": 2, "name": "P2", "xp": 6.0}


def test_the_captain_comes_from_the_captain_page_for_the_same_week():
    captain = {"gameweek": 15, "options": [{"id": 1, "name": "P1", "xp": 3.5}]}
    assert freeze_entry(SCOUT, captain, 15, DEADLINE, BEFORE)["captain"]["id"] == 1

    stale = {"gameweek": 14, "options": [{"id": 1, "name": "P1", "xp": 3.5}]}
    assert freeze_entry(SCOUT, stale, 15, DEADLINE, BEFORE)["captain"]["id"] == 2


def test_a_frozen_pick_who_does_not_feature_scores_zero():
    entry = {"shortlist": [{"id": 1, "xp": 5.0}, {"id": 2, "xp": 3.0}]}
    scored = score_frozen(entry, pd.Series({1: 8}))

    assert scored == {"scout": 4.0, "scout_xp": 4.0}
    assert score_frozen({"shortlist": []}, pd.Series(dtype=float)) == {}


REPLAYED = [
    {
        "round": 14,
        "scout": 4.0,
        "scout_xp": 5.0,
        "points so far": 3.0,
        "last season": float("nan"),
        "league": 1.3,
        "rho": 0.6,
    },
    {
        "round": 15,
        "scout": 4.0,
        "scout_xp": 5.0,
        "points so far": 3.0,
        "last season": 2.0,
        "league": 1.3,
        "rho": 0.6,
    },
]


def test_a_frozen_week_replaces_its_replay_and_keeps_the_baselines():
    frozen = {15: {"shortlist": [{"id": 7, "xp": 6.0}]}}
    actual = {14: pd.Series({7: 1}), 15: pd.Series({7: 10})}

    rows = scout_rows(REPLAYED, frozen, actual)

    assert rows[0]["source"] == "replay" and rows[0]["scout"] == 4.0
    assert rows[0]["lastSeason"] is None  # NaN is exported as null
    assert rows[1]["source"] == "frozen"
    assert rows[1]["scout"] == 10.0 and rows[1]["scoutXp"] == 6.0
    assert rows[1]["pointsSoFar"] == 3.0 and rows[1]["league"] == 1.3


def test_the_captain_record_uses_the_frozen_pick():
    record = [
        {"round": 15, "pick": "A", "pickPoints": 2, "crowd": "B", "crowdPoints": 5},
        {"round": 16, "pick": "A", "pickPoints": 9, "crowd": "B", "crowdPoints": 2},
    ]
    frozen = {15: {"captain": {"id": 3, "name": "C", "xp": 6.0}}}
    actual = {15: pd.Series({3: 12})}

    rows = captain_rows(record, frozen, actual)

    assert rows[0] | {} == {**record[0], "pick": "C", "pickPoints": 12, "source": "frozen"}
    assert rows[1]["source"] == "replay"

    summary = summarise(scout_rows(REPLAYED, {}, {}), rows)
    assert summary["captainPoints"] == 21 and summary["crowdPoints"] == 7
    assert summary["captainBeatCrowd"] == 2 and summary["captainLostToCrowd"] == 0
    assert summary["weeks"] == 2 and summary["frozenWeeks"] == 0


def test_an_empty_season_summarises_to_zero_weeks():
    assert summarise([], []) == {"weeks": 0, "frozenWeeks": 0}
    assert price_summary({}) is None


def test_freeze_rewrites_before_the_deadline_and_never_after(tmp_path, monkeypatch):
    exports = tmp_path / "exports"
    exports.mkdir()
    (exports / "scout.json").write_text(json.dumps(SCOUT))
    (exports / "gameweeks.json").write_text(json.dumps(GAMEWEEKS))
    (exports / "captain.json").write_text(json.dumps({}))
    monkeypatch.setattr(script, "EXPORTS", exports)
    monkeypatch.setattr(script, "PREDICTIONS", tmp_path / "predictions")

    script.run_freeze(BEFORE)
    path = tmp_path / "predictions" / "gw15.json"
    first = json.loads(path.read_text())

    later = datetime(2026, 12, 12, 9, tzinfo=UTC)
    script.run_freeze(later)
    assert json.loads(path.read_text())["frozenAt"] == later.isoformat()
    assert first["frozenAt"] == BEFORE.isoformat()

    locked = path.read_text()
    script.run_freeze(AFTER)
    assert path.read_text() == locked
    assert script.load_frozen()[15]["gameweek"] == 15
