"""Turn raw FPL API JSON into clean, typed pandas DataFrames.

Nothing here touches the network or the database. Every function takes decoded
JSON and returns a DataFrame, which makes the whole module testable with
hand-written fixtures.

The one job that matters most here is **type correction**. The FPL API sends
many numeric fields as JSON strings — "12.3" rather than 12.3. Left alone,
pandas stores them as text, and then:
    - .describe() silently skips them
    - sorting compares them alphabetically ("9" > "10" is True)
    - scikit-learn refuses to fit on them
So every numeric-looking string column is coerced explicitly, once, here.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import pandas as pd

logger = logging.getLogger(__name__)

# Fields the API delivers as strings but which are really numbers.
STRING_NUMERIC_FIELDS = [
    "selected_by_percent",
    "form",
    "points_per_game",
    "value_form",
    "value_season",
    "influence",
    "creativity",
    "threat",
    "ict_index",
    "expected_goals",
    "expected_assists",
    "expected_goal_involvements",
    "expected_goals_conceded",
    "ep_this",
    "ep_next",
    "price_change_percent",
]

POSITION_BY_ELEMENT_TYPE = {1: "GKP", 2: "DEF", 3: "MID", 4: "FWD"}


def coerce_numeric(df: pd.DataFrame, columns: list[str]) -> pd.DataFrame:
    """Convert string columns that hold numbers into real numeric dtypes.

    Args:
        df: Any DataFrame.
        columns: Column names to convert. Names not present are skipped, so the
            same list can be reused across endpoints with different fields.

    Returns:
        A new DataFrame with those columns converted.

    Note:
        Uses errors="coerce", which turns anything unparseable into NaN rather
        than raising. That is the right call for a feed we do not control: one
        odd value should not kill an entire pull. Unparseable values are logged
        so they never vanish silently.
    """
    df = df.copy()
    for column in columns:
        if column not in df.columns:
            continue

        converted = pd.to_numeric(df[column], errors="coerce")

        # Count values that were non-null before but NaN after — those are
        # genuine parse failures, not pre-existing nulls.
        lost = int((df[column].notna() & converted.isna()).sum())
        if lost:
            logger.warning("%s: %d value(s) could not be parsed as numeric", column, lost)

        df[column] = converted
    return df


def _select_known_columns(df: pd.DataFrame, table_columns: list[str], label: str) -> pd.DataFrame:
    """Keep only columns the database table actually has, and report drift.

    The FPL API changes between seasons — fields get added and renamed. Rather
    than crashing on an unexpected field, or silently dropping a new one that
    might matter, we log both directions and carry on.

    Args:
        df: Transformed DataFrame.
        table_columns: Column names defined in schema.sql for this table.
        label: Table name, used in log messages.

    Returns:
        DataFrame containing only columns present in the table.
    """
    new_fields = sorted(set(df.columns) - set(table_columns))
    if new_fields:
        logger.info(
            "%s: API returned %d field(s) not in schema: %s",
            label,
            len(new_fields),
            ", ".join(new_fields),
        )

    missing = sorted(set(table_columns) - set(df.columns))
    if missing:
        logger.debug("%s: schema columns absent from API response: %s", label, ", ".join(missing))

    return df[[c for c in table_columns if c in df.columns]]


def teams_frame(bootstrap: dict[str, Any], table_columns: list[str]) -> pd.DataFrame:
    """Build the teams table from bootstrap-static.

    Args:
        bootstrap: Decoded /bootstrap-static/ response.
        table_columns: Columns defined for `teams` in schema.sql.

    Returns:
        One row per Premier League club.
    """
    df = pd.DataFrame(bootstrap["teams"])
    return _select_known_columns(df, table_columns, "teams")


def gameweeks_frame(bootstrap: dict[str, Any], table_columns: list[str]) -> pd.DataFrame:
    """Build the gameweeks table from bootstrap-static's 'events' key.

    Args:
        bootstrap: Decoded /bootstrap-static/ response.
        table_columns: Columns defined for `gameweeks` in schema.sql.

    Returns:
        One row per gameweek (38 in a normal season).
    """
    df = pd.DataFrame(bootstrap["events"])
    return _select_known_columns(df, table_columns, "gameweeks")


def players_frame(bootstrap: dict[str, Any], table_columns: list[str]) -> pd.DataFrame:
    """Build the players snapshot table from bootstrap-static's 'elements' key.

    Adds derived columns the API does not provide:
        position   — "GKP"/"DEF"/"MID"/"FWD" instead of element_type 1-4
        price      — now_cost is in tenths of a million, so 125 means 12.5
        full_name  — first_name + second_name
        price_change_projected, price_change_likelihood — FPL's projection for
            the next price change, the first of the nested list it sends
        snapshot_at — UTC timestamp of this pull, for provenance

    Args:
        bootstrap: Decoded /bootstrap-static/ response.
        table_columns: Columns defined for `players` in schema.sql.

    Returns:
        One row per player.

    Raises:
        ValueError: if 'elements' is missing or empty.
    """
    players = bootstrap.get("elements")
    if not players:
        raise ValueError("bootstrap-static returned no 'elements' — cannot build players table")

    df = pd.DataFrame(players)
    df = coerce_numeric(df, STRING_NUMERIC_FIELDS)

    df["position"] = df["element_type"].map(POSITION_BY_ELEMENT_TYPE)
    df["price"] = df["now_cost"] / 10
    df["full_name"] = (df["first_name"].fillna("") + " " + df["second_name"].fillna("")).str.strip()
    df["team_id"] = df["team"]
    df["snapshot_at"] = datetime.now(UTC).isoformat()
    if "price_change_projections" in df.columns:
        upcoming = df["price_change_projections"].map(
            lambda p: p[0] if isinstance(p, list) and p else {}
        )
        df["price_change_projected"] = upcoming.map(lambda p: p.get("projected_percent"))
        df["price_change_likelihood"] = upcoming.map(lambda p: p.get("likelihood"))
        df = coerce_numeric(df, ["price_change_projected", "price_change_likelihood"])

    return _select_known_columns(df, table_columns, "players")


def fixtures_frame(fixtures: list[dict[str, Any]], table_columns: list[str]) -> pd.DataFrame:
    """Build the fixtures table from the /fixtures/ endpoint.

    The 'stats' key (a nested list of per-fixture stat breakdowns) is dropped —
    nested structures do not belong in a flat SQL column, and the same numbers
    are available per-player in player_gameweeks.

    Args:
        fixtures: Decoded /fixtures/ response.
        table_columns: Columns defined for `fixtures` in schema.sql.

    Returns:
        One row per fixture (380 in a normal season).

    Raises:
        ValueError: if the response is empty.
    """
    if not fixtures:
        raise ValueError("/fixtures/ returned no rows")

    df = pd.DataFrame(fixtures)
    return _select_known_columns(df, table_columns, "fixtures")


def player_gameweeks_frame(
    player_id: int, summary: dict[str, Any], table_columns: list[str]
) -> pd.DataFrame:
    """Build per-gameweek rows for one player from their element-summary.

    Args:
        player_id: FPL player id, added as a column since 'history' rows
            identify the player as 'element'.
        summary: Decoded /element-summary/{id}/ response.
        table_columns: Columns defined for `player_gameweeks` in schema.sql.

    Returns:
        One row per match this player has appeared in this season. Returns an
        empty DataFrame pre-season, which is normal, not an error — the API
        publishes no gameweek history until the first gameweek finishes.
    """
    history = summary.get("history") or []
    if not history:
        return pd.DataFrame(columns=table_columns)

    df = pd.DataFrame(history)
    df = coerce_numeric(df, STRING_NUMERIC_FIELDS)
    df["player_id"] = player_id

    # 'fixture' is the API's name for what schema.sql calls fixture_id.
    if "fixture" in df.columns:
        df["fixture_id"] = df["fixture"]

    return _select_known_columns(df, table_columns, "player_gameweeks")


def player_seasons_frame(
    player_id: int, summary: dict[str, Any], table_columns: list[str]
) -> pd.DataFrame:
    """Build previous-season totals for one player from their element-summary.

    Args:
        player_id: FPL player id.
        summary: Decoded /element-summary/{id}/ response.
        table_columns: Columns defined for `player_seasons` in schema.sql.

    Returns:
        One row per previous season the player featured in. Empty for players
        new to the Premier League, which is expected.
    """
    past = summary.get("history_past") or []
    if not past:
        return pd.DataFrame(columns=table_columns)

    df = pd.DataFrame(past)
    df = coerce_numeric(df, STRING_NUMERIC_FIELDS)
    df["player_id"] = player_id

    return _select_known_columns(df, table_columns, "player_seasons")


# Stats the live endpoint reports per gameweek rather than per fixture. In a
# double gameweek they cover both matches, so they are split by minutes — see
# event_live_frame.
GAMEWEEK_TOTAL_FIELDS = [
    "minutes",
    "total_points",
    "starts",
    "goals_scored",
    "assists",
    "clean_sheets",
    "goals_conceded",
    "own_goals",
    "penalties_saved",
    "penalties_missed",
    "yellow_cards",
    "red_cards",
    "saves",
    "bonus",
    "bps",
    "influence",
    "creativity",
    "threat",
    "ict_index",
    "expected_goals",
    "expected_assists",
    "expected_goal_involvements",
    "expected_goals_conceded",
    "defensive_contribution",
]


def event_live_frame(
    gameweek: int,
    live: dict[str, Any],
    fixtures: dict[int, dict[str, Any]],
    table_columns: list[str],
) -> pd.DataFrame:
    """Build per-gameweek rows for every player from one /event/{gw}/live/ call.

    Why this exists alongside player_gameweeks_frame: the element-summary route
    needs one request per player, so a season costs 592 requests and ten
    minutes. This endpoint carries the same numbers for everybody in a single
    request, which makes a full season 38 requests instead of 22,000.

    The one wrinkle is double gameweeks. `stats` is the player's total for the
    *gameweek*, while `explain` lists a block per fixture. Minutes appear in
    both, so the totals are apportioned by the share of minutes played in each
    match — exact for the single-fixture case that covers almost every row, and
    a defensible split for the rare double.

    Args:
        gameweek: The gameweek being loaded.
        live: Decoded /event/{gw}/live/ response.
        fixtures: Fixture rows by id, for home/away and opponent.
        table_columns: Columns defined for `player_gameweeks` in schema.sql.

    Returns:
        One row per player per match that is over. Empty until the first final
        whistle of the gameweek, which is normal.
    """
    rows: list[dict[str, Any]] = []

    for element in live.get("elements") or []:
        stats = element.get("stats") or {}
        blocks = element.get("explain") or []

        # Only matches that are over. The endpoint lists a block for every
        # scheduled match from the moment the gameweek opens, so without this
        # filter all 600 players get a row of zeros before a ball is kicked —
        # recording 569 blanks that never happened, which the rolling-form
        # features would then treat as evidence of not playing. A match still
        # going on is as bad: half of one looks like coming off at half-time.
        shares = _minute_shares(blocks, stats.get("minutes") or 0)

        for block, share in zip(blocks, shares, strict=True):
            fixture_id = block.get("fixture")
            if not _is_over(fixtures.get(fixture_id, {})):
                continue

            fixture = fixtures.get(fixture_id, {})
            was_home = fixture.get("team_h") is not None and _is_home(element, fixture, fixtures)

            row: dict[str, Any] = {
                "player_id": element.get("id"),
                "fixture_id": fixture_id,
                "round": gameweek,
                "kickoff_time": fixture.get("kickoff_time"),
            }

            if fixture:
                row["was_home"] = int(was_home)
                row["opponent_team"] = fixture["team_a"] if was_home else fixture["team_h"]

            for field in GAMEWEEK_TOTAL_FIELDS:
                value = stats.get(field)
                if value is None:
                    continue
                # Counts stay whole; rates and indices keep their precision.
                scaled = float(value) * share
                row[field] = round(scaled) if isinstance(value, int) else scaled

            rows.append(row)

    if not rows:
        return pd.DataFrame(columns=table_columns)

    return _select_known_columns(pd.DataFrame(rows), table_columns, "player_gameweeks")


FULL_TIME = 90


def _is_over(fixture: dict[str, Any]) -> bool:
    """Whether a match has been played out.

    `finished` waits for bonus points to be confirmed, often the next day, so
    ninety minutes on the clock counts too.
    """
    return bool(fixture.get("finished")) or (fixture.get("minutes") or 0) >= FULL_TIME


def _minute_shares(blocks: list[dict[str, Any]], total_minutes: float) -> list[float]:
    """How to divide a gameweek's totals between the fixtures it spans.

    Split by minutes played, falling back to an even split when nobody played —
    which keeps the shares summing to one rather than silently dropping rows.
    """
    if len(blocks) == 1:
        return [1.0]

    per_fixture = [_explained_minutes(block) for block in blocks]
    played = sum(per_fixture)

    if played <= 0 or total_minutes <= 0:
        return [1.0 / len(blocks)] * len(blocks)

    return [minutes / played for minutes in per_fixture]


def _explained_minutes(block: dict[str, Any]) -> float:
    """Minutes recorded in one fixture's explain block."""
    for stat in block.get("stats") or []:
        if stat.get("identifier") == "minutes":
            return float(stat.get("value") or 0)
    return 0.0


def _is_home(
    element: dict[str, Any], fixture: dict[str, Any], fixtures: dict[int, dict[str, Any]]
) -> bool:
    """Whether this player's club was at home.

    The live endpoint does not say which club a player belongs to, so this is
    resolved by the caller passing a `team_id` onto the element beforehand.
    """
    return element.get("team_id") == fixture.get("team_h")
