"""One club's side of lineups.json: the formation, the eleven and the changes."""

import pandas as pd
import pytest

from scripts.lineups import formation_evidence, side
from src.models.formation import slot_roles

CLUB, OTHER = 1, 2
TEAMS = pd.DataFrame(
    {"name": ["Us", "Them"], "short_name": ["US", "THM"], "code": [3, 7]}, index=[CLUB, OTHER]
)
CLASSES = ["GKP", *["DEF"] * 4, *["MID"] * 5, "FWD"]


def squad(extra: dict[int, dict] | None = None, **changes: dict) -> pd.DataFrame:
    """Players 1-11 in 4-2-3-1 order, all fit, plus any extras. Codes are id + 1000."""
    rows = {pid: {"position": position} for pid, position in enumerate(CLASSES, start=1)}
    rows |= extra or {}
    for pid, change in changes.items():
        rows[int(pid.removeprefix("p"))] |= change
    defaults = {
        "team_id": CLUB,
        "status": "a",
        "chance_of_playing_next_round": None,
        "news": "",
    }
    return pd.DataFrame.from_dict(
        {
            pid: defaults | {"web_name": f"P{pid}", "code": pid + 1000} | row
            for pid, row in rows.items()
        },
        orient="index",
    )


def starts(matches: list[list[int]], team_id: int = CLUB) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {"fixture": r, "round": r, "team_id": team_id, "player_key": pid, "starts": 1}
            for r, xi in enumerate(matches, start=1)
            for pid in xi
        ],
        columns=["fixture", "round", "team_id", "player_key", "starts"],
    )


def stored(players: list[int], team_code: int = 3, formation: str = "4-2-3-1") -> dict:
    """A stored match, its players given as FPL ids in formation order."""
    codes = iter(pid + 1000 for pid in players)
    lines = [[next(codes) for _ in line] for line in slot_roles(formation)]
    return {"teams": {str(team_code): {"formation": formation, "lines": lines}}}


REGULARS = list(range(1, 12))
ROLES = {1: "GK", 2: "RB", 3: "CB", 4: "CB", 5: "LB", 6: "DM", 7: "DM", 8: "RW", 9: "AM"}
ROLES |= {10: "LW", 11: "ST"}


def flat(lines: list[list[int]]) -> list[int]:
    return [pid for line in lines for pid in line]


def test_a_settled_side_is_published_in_its_real_formation():
    result = side(CLUB, starts([REGULARS] * 3), squad(), TEAMS, [stored(REGULARS)] * 3)

    assert result["formation"] == "4-2-3-1"
    assert result["formationKnown"] is True
    assert result["lines"] == [[1], [2, 3, 4, 5], [6, 7], [8, 9, 10], [11]]
    assert {c["id"]: c["role"] for c in result["xi"]} == ROLES
    assert "shape" not in result
    assert result["changes"] == [] and result["risks"] == []


def test_with_nothing_stored_it_is_a_default_formation_and_says_so():
    result = side(CLUB, starts([REGULARS] * 3), squad(), TEAMS, [])
    assert result["formation"] == "4-2-3-1"
    assert result["formationKnown"] is False
    assert sorted(flat(result["lines"])) == REGULARS


def test_a_promoted_club_with_no_matches_still_gets_an_eleven():
    result = side(CLUB, starts([]), squad(), TEAMS, [stored(REGULARS, team_code=7)])
    assert result["formationKnown"] is False
    assert sorted(flat(result["lines"])) == REGULARS


@pytest.mark.parametrize("gone", [{"status": "u"}, {"team_id": OTHER}])
def test_a_player_who_has_left_is_never_picked(gone):
    players = squad({20: {"position": "DEF"}}, p5=gone)
    result = side(CLUB, starts([REGULARS] * 3), players, TEAMS, [stored(REGULARS)] * 3)
    assert 5 not in flat(result["lines"])
    assert result["lines"][1] == [2, 3, 4, 20]
    assert result["changes"] == []


def test_a_signing_brings_his_role_from_his_old_club():
    # The left-back is injured; 21 played there elsewhere, 20 was a centre-half.
    extra = {20: {"position": "DEF"}, 21: {"position": "DEF"}}
    players = squad(extra, p5={"status": "i", "news": "Knee injury"})
    elsewhere = [stored([31, 32, 20, 34, 21, *range(36, 42)], team_code=7)]
    matches = elsewhere + [stored(REGULARS)] * 3
    result = side(CLUB, starts([REGULARS] * 3), players, TEAMS, matches)

    assert result["lines"][1] == [2, 3, 4, 21]
    [change] = result["changes"]
    assert (change["out"]["id"], change["in"]["id"]) == (5, 21)
    assert change["reason"] == "Knee injury"


def test_each_man_out_is_paired_with_whoever_takes_his_place():
    # Both full-backs are out. 20 is a left-back, 21 a right-back.
    extra = {20: {"position": "DEF"}, 21: {"position": "DEF"}}
    injured = {"status": "i", "news": "Injured"}
    players = squad(extra, p2=injured, p5=injured)
    matches = [stored([31, 21, 33, 34, 20, *range(36, 42)], team_code=7)]
    matches += [stored(REGULARS)] * 3
    result = side(CLUB, starts([REGULARS] * 3), players, TEAMS, matches)

    assert result["lines"][1] == [21, 3, 4, 20]
    assert {c["out"]["id"]: c["in"]["id"] for c in result["changes"]} == {2: 21, 5: 20}


def test_a_replacement_from_another_fpl_position_is_still_named():
    # A midfielder is suspended; the only spare men are a defender, who comes in, and a
    # defender for the injured left-back. The left-back's own replacement is not taken.
    extra = {20: {"position": "DEF"}, 21: {"position": "DEF"}}
    players = squad(extra, p5={"status": "i", "news": "Knee"}, p6={"status": "s", "news": "Ban"})
    matches = [stored([31, 32, 33, 34, 20, 21, *range(37, 42)], team_code=7)]
    matches += [stored(REGULARS)] * 3
    result = side(CLUB, starts([REGULARS] * 3), players, TEAMS, matches)

    changes = {c["out"]["id"]: c for c in result["changes"]}
    assert changes[5]["in"]["id"] == 20
    assert changes[5]["why"] == "next in line in his position"
    assert changes[6]["in"]["id"] == 21
    assert changes[6]["why"] == "comes in after a reshuffle"


def test_a_fit_reserve_goes_ahead_of_an_injured_regular():
    players = squad({20: {"position": "GKP"}}, p1={"status": "i"})
    result = side(CLUB, starts([REGULARS] * 3), players, TEAMS, [stored(REGULARS)] * 3)
    assert result["lines"][0] == [20]


def test_a_squad_with_nobody_to_spare_names_the_injured_as_risks():
    players = squad(p8={"status": "i", "news": "Out"})
    result = side(CLUB, starts([REGULARS] * 3), players, TEAMS, [stored(REGULARS)] * 3)
    assert sorted(flat(result["lines"])) == REGULARS
    [risk] = result["risks"]
    assert (risk["id"], risk["p"], risk["flag"]) == (8, 0.0, True)


def test_a_player_just_short_of_the_eleven_is_pushing():
    benched = [1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 11]
    players = squad({20: {"position": "MID"}})
    history = [REGULARS, REGULARS, REGULARS, benched]
    result = side(CLUB, starts(history), players, TEAMS, [stored(h) for h in history])
    assert result["lines"][3] == [8, 9, 20]
    assert [(c["id"], c["p"]) for c in result["pushing"]] == [(10, 0.4)]


def test_evidence_holds_both_methods_scores_over_the_same_matches():
    positions = pd.Series(CLASSES, index=[pid + 1000 for pid in REGULARS])
    matches = [
        stored(REGULARS) | {"code": r, "round": r, "kickoff": f"2026-08-0{r}"} for r in range(1, 6)
    ]
    assert formation_evidence(matches, positions) == {
        "matches": 2,
        "xi": 1.0,
        "xiOld": 1.0,
        "formation": 1.0,
        "formationLast": 1.0,
        "role": 1.0,
        "xiTeamNews": 1.0,
        "xiOldTeamNews": 1.0,
    }
