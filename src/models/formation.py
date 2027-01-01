"""Which formation a club will play, and who fills each place in it.

**Formation.** A recency-weighted vote over the formations the club has really
played (`src/ingestion/match_lineups.py` stores them).

**Roles.** The feed gives lines, not role names, but a line's depth and width
say what its places are: a back four is full-backs and centre-halves, three
behind a striker are wingers and a number ten. `slot_roles` is that rule, so a
formation nobody has played yet still works.

**Who plays where.** Every player is scored for every place: his chance of
starting, plus a smaller amount for how like his recent roles the place is.
The best total over all eleven places is the prediction. Likely starters start;
fit arranges them, and decides who comes in when two are nearly as likely.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Hashable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from functools import cache
from math import exp

import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment

from src.models.lineups import ELEVEN, last_shape, predict_xi, start_probability

DEFAULT_FORMATION = "4-2-3-1"

# Chosen on 2025-26 alone (docs/model-log.md, Experiment 13).
FORMATION_DECAY = 0.7  # each older match's vote, as a share of the next one's
ROLE_DECAY = 0.7  # the same for a player's past roles

# A perfect fit, in units of start probability. 0.2 is also the gap between the
# least certain man who started last time and the likeliest who did not, so fit
# arranges a settled side without changing who is in it.
ROLE_WEIGHT = 0.2

# A player's FPL position counts as this many matches of evidence for his role.
PRIOR_MATCHES = 0.5

# How quickly two places stop being alike: per line of depth, per half-width of
# the pitch, and for having a different name at all.
DEPTH_COST = 0.8
SIDE_COST = 0.8
ROLE_COST = 0.3

# More than any difference in start probability and fit combined, so gloves
# only change hands when there is no keeper to wear them.
WRONG_GOAL = 10.0

MIN_LINES = 3
BACK_THREE, BACK_FOUR = 3, 4
WIDE_LINE = 4  # a midfield this broad has wide men in it
FRONT_THREE = 3

# How far up the pitch each role plays, in lines.
DEPTH = {
    "GK": 0.0,
    "CB": 1.0,
    "RB": 1.2,
    "LB": 1.2,
    "RWB": 1.6,
    "LWB": 1.6,
    "DM": 2.0,
    "CM": 2.4,
    "RM": 2.8,
    "LM": 2.8,
    "AM": 3.2,
    "RW": 3.4,
    "LW": 3.4,
    "ST": 4.0,
}


@dataclass(frozen=True)
class Slot:
    """A place in a formation: its role, and how far right (+1) or left (-1)."""

    role: str
    side: float


def _flanked(wide: str, centre: str, width: int) -> list[str]:
    """A line with a man on each flank, e.g. RB CB CB LB."""
    return [f"R{wide}", *[centre] * (width - 2), f"L{wide}"]


def _defence(width: int) -> list[str]:
    if width <= BACK_THREE:
        return ["CB"] * width
    return _flanked("B" if width == BACK_FOUR else "WB", "CB", width)


def _attack(width: int) -> list[str]:
    if width < FRONT_THREE:
        return ["ST"] * width
    return _flanked("W", "ST", width)


def _midfield(lines: list[int], index: int, defence: int) -> list[str]:
    """Roles for one of the lines between defence and attack."""
    width = lines[index]
    first, last = index == 0, index == len(lines) - 1

    if width >= WIDE_LINE:
        # Behind a back three the wide men are the wing-backs.
        wide = "WB" if defence <= BACK_THREE else "M"
        holders_behind = not first and lines[index - 1] > 1
        return _flanked(wide, "AM" if holders_behind else "CM", width)
    if first and (width == 1 or (width < FRONT_THREE and not last)):
        return ["DM"] * width
    if last and not first:
        return ["AM"] * width if width < FRONT_THREE else _flanked("W", "AM", width)
    return ["CM"] * width


def slot_roles(formation: str) -> list[list[str]]:
    """A role for every place, the keeper's line first, each line right to left.

    Args:
        formation: Ten outfielders in three or more lines, e.g. "4-2-3-1".

    Raises:
        ValueError: if it is anything else.
    """
    parts = formation.split("-")
    widths = [int(part) if part.isdecimal() else 0 for part in parts]
    if len(widths) < MIN_LINES or min(widths) < 1 or sum(widths) != ELEVEN - 1:
        raise ValueError(f"not a formation: {formation!r}")
    defence, *midfield, attack = widths
    return [
        ["GK"],
        _defence(defence),
        *(_midfield(midfield, i, defence) for i in range(len(midfield))),
        _attack(attack),
    ]


@cache
def slots(formation: str) -> tuple[Slot, ...]:
    """Every place in the formation as one flat run, in `slot_roles` order."""
    return tuple(
        Slot(role, 1 - (2 * i + 1) / len(line))
        for line in slot_roles(formation)
        for i, role in enumerate(line)
    )


# What each FPL position usually means, for a player with no roles on record.
_USUAL = slots(DEFAULT_FORMATION)
USUAL_SLOTS = {
    "GKP": _USUAL[:1],
    "DEF": _USUAL[1:5],
    "MID": _USUAL[5:10],
    "FWD": _USUAL[10:],
}


@cache
def likeness(a: Slot, b: Slot) -> float:
    """How alike two places are: 1 for the same one, falling towards 0."""
    return exp(
        -DEPTH_COST * abs(DEPTH[a.role] - DEPTH[b.role])
        - SIDE_COST * abs(a.side - b.side)
        - ROLE_COST * (a.role != b.role)
    )


def predict_formation(history: Sequence[str], decay: float = FORMATION_DECAY) -> str | None:
    """The formation a club is likeliest to play next, or None with no history.

    Args:
        history: The formations it has played, oldest first.
        decay: Each older match's vote, as a share of the next one's.
    """
    votes: dict[str, float] = defaultdict(float)
    for age, formation in enumerate(reversed(history)):
        votes[formation] += decay**age
    # Votes are added latest first, so a dead heat goes to the more recent one.
    return max(votes, key=votes.__getitem__) if votes else None


def formation_history(matches: Iterable[dict], team_code: int) -> list[str]:
    """A club's formations, oldest first, from stored matches in that order."""
    key = str(team_code)
    return [match["teams"][key]["formation"] for match in matches if key in match["teams"]]


def _placed(side: dict) -> Iterable[tuple[int, Slot]]:
    """Each player of a stored side with the place he filled."""
    players = [player for line in side["lines"] for player in line]
    return zip(players, slots(side["formation"]), strict=True)


def player_slots(matches: Iterable[dict]) -> dict[int, list[Slot]]:
    """Every place each player has started in, oldest first, whatever his club."""
    past: dict[int, list[Slot]] = defaultdict(list)
    for match in matches:
        for side in match["teams"].values():
            for player, slot in _placed(side):
                past[player].append(slot)
    return dict(past)


def role_fit(
    past: Sequence[Slot], position: str | float, places: Sequence[Slot], decay: float = ROLE_DECAY
) -> np.ndarray:
    """How well a player suits each place, from 0 to 1.

    His past roles count by recency. His FPL position is mixed in as a little
    evidence, which is all there is for a new signing.
    """
    usual = USUAL_SLOTS.get(position, _USUAL[1:])
    weight = PRIOR_MATCHES / len(usual)
    evidence = [(slot, weight) for slot in usual]
    evidence += [(slot, decay**age) for age, slot in enumerate(reversed(past))]
    total = sum(w for _, w in evidence)
    return np.array([sum(w * likeness(s, place) for s, w in evidence) for place in places]) / total


def assign(
    start: pd.Series,
    positions: pd.Series,
    past: Mapping[Hashable, Sequence[Slot]],
    formation: str,
    role_weight: float = ROLE_WEIGHT,
) -> list[list]:
    """Pick the eleven and place them.

    Args:
        start: Chance of starting by player. Below zero marks a player who is
            ruled out and may only make up the numbers.
        positions: FPL position by player; only keepers go in goal.
        past: Places each player has filled, oldest first.
        formation: The formation to fill.
        role_weight: What a perfect fit is worth in start probability.

    Returns:
        Players by line, the keeper's first, each line right to left.

    Raises:
        ValueError: with fewer than eleven players to choose from.
    """
    if len(start) < ELEVEN:
        raise ValueError(f"cannot pick an eleven from {len(start)} players")
    places = slots(formation)
    classes = positions.reindex(start.index)
    fit = np.array([role_fit(past.get(p, ()), classes[p], places) for p in start.index])
    score = start.to_numpy(dtype=float)[:, None] + role_weight * fit
    keeper = (classes == "GKP").to_numpy()
    score[~keeper, 0] -= WRONG_GOAL
    score[keeper, 1:] -= WRONG_GOAL

    players, filled = linear_sum_assignment(score, maximize=True)
    by_place = dict(zip(filled, start.index[players], strict=True))
    ordered = iter([by_place[i] for i in range(ELEVEN)])
    return [[next(ordered) for _ in line] for line in slot_roles(formation)]


@dataclass(frozen=True)
class FormationBacktest:
    """Shares got right over the same team-matches by the old method and the new."""

    matches: int
    xi: float
    xi_old: float
    formation: float
    formation_last: float
    role: float


def backtest(
    matches: Iterable[dict],
    positions: pd.Series,
    min_history: int = 3,
    *,
    absences_known: bool = False,
) -> FormationBacktest:
    """Predict every team-match from the matches before it, old way and new.

    The old way is `predict_xi` in the last eleven's count of FPL positions.

    Args:
        matches: One season's stored matches, in any order.
        positions: FPL position by player code.
        min_history: Matches a club needs before it is predicted.
        absences_known: Tell both methods which of the last eleven will not
            start. Not a forecast: it stands in for team news, to see who each
            method brings in.

    Returns:
        Shares of starters right, of formations exactly right (against assuming
        the last one again), and of rightly picked starters given the role they
        then played.
    """
    ordered = sorted(matches, key=lambda m: (m["kickoff"], m["code"]))
    past: dict[int, list[Slot]] = defaultdict(list)
    formations: dict[str, list[str]] = defaultdict(list)
    elevens: dict[str, list[set]] = defaultdict(list)
    scores: list[tuple[float, ...]] = []
    placed = placed_right = 0

    for match in ordered:
        for team, side in match["teams"].items():
            actual = {player: slot.role for player, slot in _placed(side)}
            history = elevens[team]
            if len(history) >= min_history:
                squad = sorted(set().union(*history))
                matrix = pd.DataFrame(
                    [[int(p in xi) for p in squad] for xi in history], columns=squad
                )
                start = start_probability(matrix)
                if absences_known:
                    start[sorted(history[-1] - set(actual))] = -1.0
                old = predict_xi(start, positions, last_shape(matrix, positions))

                formation = predict_formation(formations[team])
                lines = assign(start, positions, past, formation)
                chosen = [player for line in lines for player in line]
                for player, slot in zip(chosen, slots(formation), strict=True):
                    if player in actual:
                        placed += 1
                        placed_right += slot.role == actual[player]
                scores.append(
                    (
                        len(set(chosen) & set(actual)) / ELEVEN,
                        len(set(old) & set(actual)) / ELEVEN,
                        formation == side["formation"],
                        formations[team][-1] == side["formation"],
                    )
                )
        # Learn from the match only once both sides have been predicted.
        for team, side in match["teams"].items():
            formations[team].append(side["formation"])
            elevens[team].append({player for line in side["lines"] for player in line})
            for player, slot in _placed(side):
                past[player].append(slot)

    xi, xi_old, exact, exact_last = np.mean(scores, axis=0) if scores else [float("nan")] * 4
    return FormationBacktest(
        matches=len(scores),
        xi=float(xi),
        xi_old=float(xi_old),
        formation=float(exact),
        formation_last=float(exact_last),
        role=placed_right / placed if placed else float("nan"),
    )
