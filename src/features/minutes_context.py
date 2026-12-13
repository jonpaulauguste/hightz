"""Context for the minutes model beyond a player's own recent minutes.

Experiment 11 asks whether a manager's team sheet can be read from more than
the player's last few matches. Four kinds of context, each known before
kick-off:

- **Team strength, own and opponent's.** Rolling xG for and against before the
  match, from src.features.teams. FPL's 1-5 difficulty is coarse and slow to
  move; this is neither.
- **Rest.** Days since the club's previous league match. A short turnaround is
  when managers rotate.
- **Reliability over a longer window.** Share of the last ten matches' minutes,
  and how many matches in a row the player has started.
- **Price.** What the game charges for him, a slow-moving proxy for how secure
  his place is.

Every column uses only earlier matches or facts fixed before the deadline, and
the functions work unchanged on the archive (`load_history`) and this season's
table (`load_gameweeks`).
"""

from __future__ import annotations

import pandas as pd

from src.features.teams import add_team_form, match_totals

# Columns this module adds, grouped as the experiment tests them.
TEAM_FORM = ["team_xg_last", "team_xgc_last", "team_points_last"]
OPPONENT_FORM = ["opp_xg_last", "opp_xgc_last", "opp_points_last"]
REST = ["rest_days"]
RELIABILITY = ["minutes_share_last10", "start_streak"]
PRICE = ["price"]

CONTEXT_GROUPS: dict[str, list[str]] = {
    "opponent": OPPONENT_FORM,
    "own team": TEAM_FORM,
    "rest": REST,
    "reliability": RELIABILITY,
    "price": PRICE,
}

LONG_WINDOW = 10
# A gap longer than this is an international break or the season start, not
# rest in the rotation sense; capped so it can't dominate a split.
MAX_REST_DAYS = 21


def _match_keys(frame: pd.DataFrame) -> pd.DataFrame:
    """`season`, `fixture` and the playing side's `side` on every row.

    The archive names a row's club in `team`. This season's table carries the
    player's *current* club, which is wrong for anyone transferred mid-season,
    so the side is read from the fixture instead where it is there.
    """
    keys = pd.DataFrame(index=frame.index)
    keys["season"] = frame["season"] if "season" in frame.columns else "current"
    keys["fixture"] = frame["fixture"] if "fixture" in frame.columns else frame.get("fixture_id")
    if {"team_h", "team_a", "was_home"} <= set(frame.columns) and frame["team_h"].notna().any():
        keys["side"] = frame["team_h"].where(frame["was_home"].astype(bool), frame["team_a"])
    else:
        keys["side"] = frame["team"]
    return keys


def add_team_context(frame: pd.DataFrame) -> pd.DataFrame:
    """Add own and opponent rolling form, and rest days, to each played row.

    Args:
        frame: Per-player-per-match rows with `expected_goals`, `goals_scored`,
            `round` and `kickoff_time`.

    Returns:
        The frame with TEAM_FORM, OPPONENT_FORM and REST columns. Rows without
        a fixture (a future row being predicted) get nulls here; the live path
        fills them from the fixture list.
    """
    if frame.empty:
        return frame.assign(**{c: pd.Series(dtype=float) for c in TEAM_FORM + OPPONENT_FORM + REST})

    keys = _match_keys(frame)
    rows = pd.DataFrame(
        {
            "season": keys["season"],
            "fixture": keys["fixture"],
            "team": keys["side"],
            "round": frame["round"],
            "expected_goals": pd.to_numeric(frame["expected_goals"], errors="coerce"),
            "goals_scored": frame["goals_scored"],
        }
    ).dropna(subset=["fixture", "team"])

    form = add_team_form(match_totals(rows))
    # Opponent's form: exactly two sides per fixture, so it is the fixture's
    # total less this side's own.
    per_fixture = form.groupby(["season", "fixture"])
    for own, opp in zip(TEAM_FORM, OPPONENT_FORM, strict=True):
        form[opp] = per_fixture[own].transform("sum", min_count=2) - form[own]

    kickoffs = pd.DataFrame(
        {
            "season": keys["season"],
            "fixture": keys["fixture"],
            "team": keys["side"],
            "kickoff": pd.to_datetime(frame["kickoff_time"], utc=True, errors="coerce"),
        }
    ).dropna()
    kickoffs = kickoffs.drop_duplicates(["season", "fixture", "team"]).sort_values("kickoff")
    gap = kickoffs.groupby(["season", "team"])["kickoff"].diff().dt.total_seconds() / 86_400
    kickoffs["rest_days"] = gap.clip(upper=MAX_REST_DAYS)
    form = form.merge(
        kickoffs[["season", "fixture", "team", "rest_days"]],
        on=["season", "fixture", "team"],
        how="left",
    )

    joined = keys.rename(columns={"side": "team"}).merge(
        form[["season", "fixture", "team", *TEAM_FORM, *OPPONENT_FORM, *REST]],
        on=["season", "fixture", "team"],
        how="left",
    )
    out = frame.copy()
    for column in TEAM_FORM + OPPONENT_FORM + REST:
        out[column] = joined[column].to_numpy()
    return out


def add_player_context(frame: pd.DataFrame) -> pd.DataFrame:
    """Add long-window minutes share, the run of starts, and price.

    Args:
        frame: Per-player-per-match rows with `player_id`, `round`, `minutes`,
            `starts` and `value` (tenths of a million).

    Returns:
        The frame with RELIABILITY and PRICE columns, each from earlier
        matches only (price is the one set before this gameweek's deadline).
    """
    frame = frame.sort_values(["player_id", "round"]).copy()
    grouped = frame.groupby("player_id", sort=False)

    previous_minutes = grouped["minutes"].shift(1)
    frame["minutes_share_last10"] = (
        previous_minutes.groupby(frame["player_id"])
        .transform(lambda s: s.rolling(LONG_WINDOW, min_periods=1).mean())
        .div(90)
        .clip(0, 1)
    )

    # Starts in a row before this match: a running count that resets on any
    # match he didn't start.
    started = (grouped["starts"].shift(1) > 0).astype(float)
    started[grouped["starts"].shift(1).isna()] = float("nan")
    block = (started != 1).groupby(frame["player_id"]).cumsum()
    frame["start_streak"] = started.groupby([frame["player_id"], block]).cumsum()

    frame["price"] = pd.to_numeric(frame.get("value"), errors="coerce") / 10
    return frame


def add_context_features(frame: pd.DataFrame) -> pd.DataFrame:
    """Every Experiment 11 column, for the archive or this season."""
    if frame.empty:
        return frame
    return add_team_context(add_player_context(frame))
