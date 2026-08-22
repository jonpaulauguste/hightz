"""Team form and quality, from what teams create and concede.

**Why not just use fixture difficulty.** FPL's difficulty rating is a number
between 1 and 5 set before a ball is kicked and revised rarely. It cannot know
that a promoted side is conceding two expected goals a game, or that last
season's fourth-placed team has stopped creating anything. Expected goals for
and against measure what is actually happening, they stabilise far faster than
goals do, and they are the two numbers a scout actually wants: can this team's
attackers get chances, and can this opponent stop them.

**How team xG is derived.** FPL publishes expected goals per player, not per
team, so a team's xG in a match is the sum of its players'. Expected goals
*conceded* is deliberately not summed the same way: FPL reports it per player
for the time they were on the pitch, so adding it up across a team multiplies
the same chances by eleven. A team's xGC is the opposition's xG in that
fixture, which is the same quantity measured once.

Everything here is shifted by one match before it is used, for the same reason
as the player features: a row describing a fixture may only contain what was
knowable before it kicked off.
"""

from __future__ import annotations

import logging

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

# Matches to average over. Six is roughly where a team's expected-goals rate
# stops being noise and starts being a description of the side.
TEAM_WINDOW = 6

# Matches counted for a streak. Beyond five, a run stops being current form.
STREAK_WINDOW = 5

# Two sides play in a football match.
TEAMS_PER_FIXTURE = 2


def match_totals(rows: pd.DataFrame) -> pd.DataFrame:
    """Reduce per-player rows to one row per team per match.

    Args:
        rows: Per-player-per-fixture rows, with `season`, `fixture`, `team`,
            `round` and `expected_goals`.

    Returns:
        One row per team per fixture with `xg`, and `xgc` taken from the
        opponent's xg in the same fixture.
    """
    required = {"season", "fixture", "team", "round", "expected_goals"}
    missing = required - set(rows.columns)
    if missing:
        raise ValueError(f"match_totals needs columns {sorted(missing)}")

    totals = (
        rows.groupby(["season", "fixture", "team", "round"], as_index=False)
        .agg(xg=("expected_goals", "sum"), goals=("goals_scored", "sum"))
        .sort_values(["season", "round", "fixture"])
    )

    # The other side of the same fixture. Exactly two teams play in one, so the
    # sum of both minus this team's own value is the opponent's.
    per_fixture = totals.groupby(["season", "fixture"])
    totals["xgc"] = per_fixture["xg"].transform("sum") - totals["xg"]
    totals["conceded"] = per_fixture["goals"].transform("sum") - totals["goals"]

    # A fixture with only one side present is not a match — it means the other
    # team's rows are missing, and its xgc would read as a clean sheet.
    complete = per_fixture["team"].transform("size") == TEAMS_PER_FIXTURE
    if not complete.all():
        logger.warning("dropped %d team-matches with no opponent rows", int((~complete).sum()))

    return totals[complete].reset_index(drop=True)


def add_team_form(totals: pd.DataFrame) -> pd.DataFrame:
    """Add rolling quality and form, using only earlier matches.

    Args:
        totals: Output of match_totals().

    Returns:
        The frame with `team_xg_last`, `team_xgc_last`, `team_points_last`,
        `team_unbeaten`, `team_winless` and `team_matches_played`.
    """
    if totals.empty:
        return totals

    frame = totals.sort_values(["season", "team", "round", "fixture"]).copy()
    grouped = frame.groupby(["season", "team"], sort=False)

    # Result of each match, for form and streaks.
    frame["result"] = np.select(
        [frame["goals"] > frame["conceded"], frame["goals"] == frame["conceded"]],
        ["W", "D"],
        default="L",
    )
    frame["match_points"] = frame["result"].map({"W": 3, "D": 1, "L": 0})

    for column, name in [("xg", "team_xg_last"), ("xgc", "team_xgc_last")]:
        previous = grouped[column].shift(1)
        frame[name] = previous.groupby([frame["season"], frame["team"]]).transform(
            lambda s: s.rolling(TEAM_WINDOW, min_periods=1).mean()
        )

    previous_points = grouped["match_points"].shift(1)
    frame["team_points_last"] = previous_points.groupby([frame["season"], frame["team"]]).transform(
        lambda s: s.rolling(STREAK_WINDOW, min_periods=1).mean()
    )

    frame["team_matches_played"] = grouped.cumcount()

    previous_result = grouped["result"].shift(1)
    frame["team_unbeaten"] = _streak(previous_result, frame, {"W", "D"})
    frame["team_winless"] = _streak(previous_result, frame, {"D", "L"})

    return frame


def _streak(results: pd.Series, frame: pd.DataFrame, keep: set[str]) -> pd.Series:
    """Length of the current run of results in `keep`, ending before this match.

    Counted from the shifted results, so a team's streak never includes the
    match being described.
    """
    matched = results.isin(keep)

    # Standard trick: a run ends where the condition fails, so cumulative count
    # minus the count at the last failure gives the length of the current run.
    groups = (~matched).groupby([frame["season"], frame["team"]]).cumsum()
    return (
        matched.groupby([frame["season"], frame["team"], groups])
        .cumsum()
        .where(matched, 0)
        .astype(int)
    )


def team_strength(totals: pd.DataFrame, window: int = TEAM_WINDOW) -> pd.DataFrame:
    """Each team's current attack and defence quality, as of their last match.

    Unlike add_team_form this is not a training feature — it is the answer to
    "how good is this team right now", used to rate the fixtures ahead.

    Args:
        totals: Output of match_totals().
        window: Matches to average over.

    Returns:
        One row per season and team with `xg`, `xgc`, `points`, `played`,
        `unbeaten` and `winless`.
    """
    if totals.empty:
        return pd.DataFrame(
            columns=["season", "team", "xg", "xgc", "points", "played", "unbeaten", "winless"]
        )

    frame = add_team_form(totals)
    latest = frame.sort_values(["season", "team", "round", "fixture"]).groupby(
        ["season", "team"], as_index=False
    )

    # Roll forward one more match than add_team_form does: the streak columns
    # there exclude the row they sit on, and here the last row *has* happened.
    def summarise(group: pd.DataFrame) -> pd.Series:
        recent = group.tail(window)
        results = group["result"].tolist()

        return pd.Series(
            {
                "xg": recent["xg"].mean(),
                "xgc": recent["xgc"].mean(),
                "points": group.tail(STREAK_WINDOW)["match_points"].mean(),
                "played": len(group),
                "unbeaten": _run_length(results, {"W", "D"}),
                "winless": _run_length(results, {"D", "L"}),
            }
        )

    return latest.apply(summarise, include_groups=False).reset_index(drop=True)


def _run_length(results: list[str], keep: set[str]) -> int:
    """How many of the most recent results are in `keep`, counting backwards."""
    run = 0
    for result in reversed(results):
        if result not in keep:
            break
        run += 1
    return run
