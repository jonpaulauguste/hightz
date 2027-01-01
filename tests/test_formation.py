"""Formations: the roles in each, which one comes next, and who plays where."""

import json
from pathlib import Path

import pandas as pd
import pytest

from src.models.formation import (
    DEFAULT_FORMATION,
    FormationBacktest,
    assign,
    backtest,
    formation_history,
    player_slots,
    predict_formation,
    slot_roles,
    slots,
)

STORE = Path(__file__).resolve().parents[1] / "data" / "formations" / "2026-27.json"

BACK_FOUR = ["RB", "CB", "CB", "LB"]
WIDE_FOUR = ["RM", "CM", "CM", "LM"]


class TestSlotRoles:
    """One role per slot, the keeper first, each line right to left."""

    @pytest.mark.parametrize(
        ("formation", "outfield"),
        [
            ("4-2-3-1", [BACK_FOUR, ["DM", "DM"], ["RW", "AM", "LW"], ["ST"]]),
            ("4-3-3", [BACK_FOUR, ["CM", "CM", "CM"], ["RW", "ST", "LW"]]),
            ("4-4-2", [BACK_FOUR, WIDE_FOUR, ["ST", "ST"]]),
            ("4-4-1-1", [BACK_FOUR, WIDE_FOUR, ["AM"], ["ST"]]),
            ("4-1-4-1", [BACK_FOUR, ["DM"], WIDE_FOUR, ["ST"]]),
            ("4-3-2-1", [BACK_FOUR, ["CM", "CM", "CM"], ["AM", "AM"], ["ST"]]),
            ("4-3-1-2", [BACK_FOUR, ["CM", "CM", "CM"], ["AM"], ["ST", "ST"]]),
            ("4-1-2-1-2", [BACK_FOUR, ["DM"], ["CM", "CM"], ["AM"], ["ST", "ST"]]),
            ("4-5-1", [BACK_FOUR, ["RM", "CM", "CM", "CM", "LM"], ["ST"]]),
            ("3-4-2-1", [["CB"] * 3, ["RWB", "CM", "CM", "LWB"], ["AM", "AM"], ["ST"]]),
            ("3-4-3", [["CB"] * 3, ["RWB", "CM", "CM", "LWB"], ["RW", "ST", "LW"]]),
            ("3-5-2", [["CB"] * 3, ["RWB", "CM", "CM", "CM", "LWB"], ["ST", "ST"]]),
            ("3-1-4-2", [["CB"] * 3, ["DM"], ["RWB", "CM", "CM", "LWB"], ["ST", "ST"]]),
            ("3-2-4-1", [["CB"] * 3, ["DM", "DM"], ["RWB", "AM", "AM", "LWB"], ["ST"]]),
            ("5-3-2", [["RWB", "CB", "CB", "CB", "LWB"], ["CM"] * 3, ["ST", "ST"]]),
            ("5-4-1", [["RWB", "CB", "CB", "CB", "LWB"], WIDE_FOUR, ["ST"]]),
        ],
    )
    def test_roles(self, formation, outfield):
        assert slot_roles(formation) == [["GK"], *outfield]

    def test_every_stored_formation_has_a_keeper_ten_outfielders_and_a_striker(self):
        matches = json.loads(STORE.read_text())["matches"]
        seen = {side["formation"] for m in matches for side in m["teams"].values()}
        for formation in seen:
            roles = slot_roles(formation)
            assert sum(len(line) for line in roles) == 11
            assert sum(line.count("GK") for line in roles) == 1
            assert "ST" in roles[-1]

    @pytest.mark.parametrize("bad", ["3-7-1", "4-4-3", "", "4-x-2", "10", "4-0-6"])
    def test_something_that_is_not_a_formation_is_refused(self, bad):
        with pytest.raises(ValueError, match="formation"):
            slot_roles(bad)


class TestPredictFormation:
    """The club's recent formations, the latest counting most."""

    def test_no_history_is_none(self):
        assert predict_formation([]) is None

    def test_an_old_habit_does_not_outvote_a_new_one(self):
        assert predict_formation(["4-4-2"] * 8 + ["3-4-2-1"] * 3) == "3-4-2-1"

    def test_a_one_off_a_while_ago_is_ignored(self):
        assert predict_formation(["4-3-3", "4-3-3", "5-4-1", "4-3-3"]) == "4-3-3"


def eleven(formation: str = "4-2-3-1", first: int = 1) -> dict:
    """A stored side whose players are numbered from `first`, keeper first."""
    lines, player = [], first
    for line in slot_roles(formation):
        lines.append(list(range(player, player + len(line))))
        player += len(line)
    return {"formation": formation, "lines": lines}


def match(round_: int, teams: dict) -> dict:
    return {
        "code": round_,
        "round": round_,
        "kickoff": f"2026-08-{round_:02d}T14:00:00Z",
        "teams": teams,
    }


POSITIONS = pd.Series(
    {1: "GKP"}
    | dict.fromkeys(range(2, 6), "DEF")
    | dict.fromkeys(range(6, 11), "MID")
    | {11: "FWD"}
)


class TestHistory:
    """What the stored matches say about clubs and players."""

    matches = (
        match(1, {"3": eleven("4-3-3"), "7": eleven("4-4-2", first=50)}),
        match(2, {"7": eleven("5-4-1")}),
    )

    def test_a_clubs_formations_are_oldest_first(self):
        assert formation_history(self.matches, 7) == ["4-4-2", "5-4-1"]
        assert formation_history(self.matches, 99) == []

    def test_a_players_roles_follow_him_to_a_new_club(self):
        past = player_slots(self.matches)
        assert [slot.role for slot in past[2]] == ["RB", "RWB"]


class TestAssign:
    """Who starts, and where he stands."""

    past = player_slots([match(1, {"3": eleven()})])

    def test_regulars_return_to_their_own_places(self):
        start = pd.Series(1.0, index=list(range(11, 0, -1)))
        assert assign(start, POSITIONS, self.past, "4-2-3-1") == eleven()["lines"]

    def test_an_understudy_takes_the_side_he_knows(self):
        # 20 has only ever played on the left and 21 on the right; both full-backs are out.
        past = self.past | {20: [slots("4-4-2")[4]], 21: [slots("4-4-2")[1]]}
        start = pd.Series(1.0, index=[1, 3, 4, 6, 7, 8, 9, 10, 11, 20, 21])
        positions = pd.concat([POSITIONS, pd.Series({20: "DEF", 21: "DEF"})])
        assert assign(start, positions, past, "4-2-3-1")[1] == [21, 3, 4, 20]

    def test_without_history_his_fpl_position_places_him(self):
        start = pd.Series(1.0, index=POSITIONS.index[::-1])
        lines = assign(start, POSITIONS, {}, "4-4-2")
        assert lines[0] == [1]
        assert sorted(lines[1]) == [2, 3, 4, 5]
        assert 11 in lines[3]

    def test_a_clear_favourite_starts_even_out_of_position(self):
        # 20 is a natural centre-half but rarely starts; nobody who does may lose out to him.
        past = self.past | {20: [slots("4-2-3-1")[2]]}
        start = pd.Series({**dict.fromkeys(range(1, 12), 0.9), 20: 0.3})
        positions = pd.concat([POSITIONS, pd.Series({20: "DEF"})])
        lines = assign(start, positions, past, "5-4-1")
        assert sorted(p for line in lines for p in line) == list(range(1, 12))

    def test_a_near_tie_goes_to_the_better_fit(self):
        # The left-back is out. A striker is a shade likelier than a left-back to start.
        past = self.past | {20: [slots("4-2-3-1")[4]], 21: [slots("4-2-3-1")[10]]}
        start = pd.Series({p: 1.0 for p in range(1, 12) if p != 5} | {20: 0.30, 21: 0.33})
        positions = pd.concat([POSITIONS, pd.Series({20: "DEF", 21: "FWD"})])
        assert assign(start, positions, past, "4-2-3-1")[1] == [2, 3, 4, 20]

    def test_a_second_keeper_never_plays_outfield(self):
        start = pd.Series({**dict.fromkeys(range(1, 11), 1.0), 11: 0.0, 20: 0.9})
        positions = pd.concat([POSITIONS, pd.Series({20: "GKP"})])
        lines = assign(start, positions, self.past, "4-2-3-1")
        assert lines[0] == [1]
        assert 20 not in [p for line in lines for p in line]

    def test_an_unlikely_keeper_still_beats_an_outfielder_in_goal(self):
        start = pd.Series({**dict.fromkeys(range(1, 12), 1.0), 1: -1.0, 12: 1.0})
        positions = pd.concat([POSITIONS, pd.Series({12: "MID"})])
        assert assign(start, positions, self.past, "4-2-3-1")[0] == [1]

    def test_with_no_keeper_at_all_somebody_goes_in_goal(self):
        start = pd.Series(1.0, index=range(2, 13))
        positions = pd.concat([POSITIONS, pd.Series({12: "MID"})])
        lines = assign(start, positions, self.past, "4-2-3-1")
        assert [len(line) for line in lines] == [1, 4, 2, 3, 1]

    def test_fewer_than_eleven_players_is_an_error(self):
        with pytest.raises(ValueError, match="10 players"):
            assign(pd.Series(1.0, index=range(1, 11)), POSITIONS, {}, DEFAULT_FORMATION)


class TestBacktest:
    """Each match predicted from the ones before it, old method and new alike."""

    def test_a_settled_side_is_predicted_exactly(self):
        matches = [match(r, {"3": eleven()}) for r in range(1, 6)]
        result = backtest(matches, POSITIONS)
        assert result == FormationBacktest(
            matches=2, xi=1.0, xi_old=1.0, formation=1.0, formation_last=1.0, role=1.0
        )

    def test_a_change_cannot_be_seen_coming(self):
        matches = [match(r, {"3": eleven()}) for r in range(1, 4)]
        matches.append(match(4, {"3": eleven("4-3-3")}))
        result = backtest(matches, POSITIONS)
        assert result.matches == 1
        assert result.xi == 1.0
        assert result.formation == 0.0
        assert result.role < 1.0

    def test_order_comes_from_kickoff_not_from_the_list(self):
        matches = [match(r, {"3": eleven()}) for r in range(1, 4)]
        matches.append(match(4, {"3": eleven("4-3-3")}))
        assert backtest(matches[::-1], POSITIONS) == backtest(matches, POSITIONS)

    def test_absentees_known_beforehand_are_replaced(self):
        # Player 20 starts whenever 11 misses out, and the match-day news says 11 is out.
        without = eleven()
        without["lines"][-1] = [20]
        positions = pd.concat([POSITIONS, pd.Series({20: "FWD"})])
        sides = [eleven(), without, eleven(), eleven(), without]
        matches = [match(r, {"3": side}) for r, side in enumerate(sides, start=1)]
        assert backtest(matches, positions).xi == pytest.approx((1 + 10 / 11) / 2)
        assert backtest(matches, positions, absences_known=True).xi == 1.0
