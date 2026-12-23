"""Assembling what the scout needs to rate a player.

One code path builds the inputs for both jobs: projecting the season in
progress, and back-testing the whole idea against four seasons of archive. If
those diverged, the backtest would be measuring a different model from the one
that ships — which is the usual way a promising backtest turns into a
disappointing feature.

The frame everything is built from has one row per player per match, with
`season`, `player_key`, `position`, `team`, `round`, `fixture`, `minutes`,
`was_home`, the underlying stats, and `total_points`.
"""

from __future__ import annotations

import logging

import numpy as np
import pandas as pd

from src.ingestion.database import STILL_TO_PICK
from src.models.minutes import FULL_MINUTES
from src.models.scout import POSITIONS, SHRINK_PERSONAL, SHRINK_POSITIONAL, shrink

logger = logging.getLogger(__name__)

# Per-90 rates the scout estimates for each player.
RATE_COLUMNS = {
    "xg90": "expected_goals",
    "xa90": "expected_assists",
    "dc90": "defensive_contribution",
    "saves90": "saves",
    "bonus_rate": "bonus",
}

# A regular, for the positional mean: at least this share of the minutes the
# busiest player has had so far. Validated alongside the per-stat shrinkage in
# model-log Experiment 7.
REGULAR_SHARE = 0.6

# A player needs to have been on the pitch this long before their own rate is
# worth computing at all. Below it the denominator makes anything explode.
MIN_MINUTES_FOR_RATE = 45

FULL_MATCH = 90


def opponents(rows: pd.DataFrame) -> pd.DataFrame:
    """Work out who each team played, from the rows themselves.

    The archive identifies opponents by a numeric id that is only meaningful
    within one season, while team quality is keyed by name. Rather than
    maintaining a mapping, the opponent is recovered from the fixture: two
    teams appear in it, so the other one is the opponent.

    Args:
        rows: Per-player-per-match rows with `season`, `fixture`, `team`.

    Returns:
        `season`, `fixture`, `team`, `opponent`.
    """
    sides = rows[["season", "fixture", "team"]].drop_duplicates()
    pairs = sides.merge(sides, on=["season", "fixture"], suffixes=("", "_other"))

    return (
        pairs[pairs["team"] != pairs["team_other"]]
        .rename(columns={"team_other": "opponent"})
        .reset_index(drop=True)
    )


def player_rates(
    played: pd.DataFrame,
    prior: pd.DataFrame | None = None,
    roster: pd.DataFrame | None = None,
) -> pd.DataFrame:
    """Per-90 rates for every player, shrunk toward a prior.

    Args:
        played: Matches already played, in the canonical frame shape.
        prior: Optional per-player totals from an earlier season, with
            `player_key`, `minutes` and the raw stat columns. Players missing
            from it fall back to their position's mean.
        roster: Every player who *could* be picked, with `player_key`,
            `position` and `team`. Without it the scout can only see players
            who have already featured — which in the second gameweek of a
            season is the two clubs who have kicked off, and a shortlist drawn
            from those is not a shortlist.

    Returns:
        One row per player with `minutes`, the per-90 rates, `starts`, and the
        `position` and `team` they most recently played for.
    """
    if played.empty and roster is None:
        return pd.DataFrame(columns=["player_key", "position", "team", "minutes", *RATE_COLUMNS])

    if played.empty:
        # Nobody has kicked a ball yet. Everyone still gets rated, entirely
        # from their prior — which is the whole point of having one.
        counts = ["minutes", "matches", "starts", *RATE_COLUMNS.values()]
        totals = roster.assign(**dict.fromkeys(counts, 0))
        return _shrink_rates(totals, prior)

    totals = played.groupby("player_key", as_index=False).agg(
        minutes=("minutes", "sum"),
        matches=("minutes", "size"),
        starts=("minutes", lambda s: int((s >= FULL_MINUTES).sum())),
        **{stat: (stat, "sum") for stat in RATE_COLUMNS.values()},
    )

    # Position and club as of the most recent match, not the first.
    latest = (
        played.sort_values(["round", "fixture"])
        .groupby("player_key", as_index=False)
        .last()[["player_key", "position", "team"]]
        if not played.empty
        else pd.DataFrame(columns=["player_key", "position", "team"])
    )
    totals = totals.merge(latest, on="player_key", how="left")

    if roster is not None:
        # Everyone who has not played yet joins on nil minutes, which is the
        # truth about them and exactly what the shrinkage expects.
        totals = roster.merge(
            totals.drop(columns=["position", "team"]), on="player_key", how="left"
        )
        counts = ["minutes", "matches", "starts", *RATE_COLUMNS.values()]
        totals[counts] = totals[counts].fillna(0)

    return _shrink_rates(totals, prior)


def _shrink_rates(totals: pd.DataFrame, prior: pd.DataFrame | None) -> pd.DataFrame:
    """Blend each player's observed rates toward their prior."""
    observed = _per_90(totals)
    prior_rates = _prior_rates(prior)
    position_means = _position_means(observed, totals, prior_rates)

    for rate in RATE_COLUMNS:
        fallback = totals["position"].map(position_means[rate]).astype(float)
        threshold = pd.Series(float(SHRINK_POSITIONAL[rate]), index=totals.index)

        # A prior that carries only some of the columns is still useful for
        # those it has; the rest fall through to the positional mean. A
        # player's own record is a better prior than his position's, so it
        # takes longer for this season to outweigh it.
        if prior_rates is not None and rate in prior_rates:
            from_prior = totals["player_key"].map(prior_rates[rate])
            threshold = threshold.where(from_prior.isna(), float(SHRINK_PERSONAL[rate]))
            fallback = from_prior.fillna(fallback)

        totals[rate] = shrink(observed[rate], totals["minutes"], fallback, threshold)

    if prior is not None and not prior.empty:
        totals["prior_minutes"] = totals["player_key"].map(prior.set_index("player_key")["minutes"])

    return totals


def _per_90(totals: pd.DataFrame) -> pd.DataFrame:
    """Raw per-90 rates, before any shrinking."""
    minutes = totals["minutes"].where(totals["minutes"] >= MIN_MINUTES_FOR_RATE)
    return pd.DataFrame(
        {rate: totals[stat] / minutes * FULL_MATCH for rate, stat in RATE_COLUMNS.items()}
    )


def _prior_rates(prior: pd.DataFrame | None) -> dict[str, pd.Series] | None:
    """Per-90 rates from an earlier season, keyed by player."""
    if prior is None or prior.empty:
        return None

    minutes = prior["minutes"].where(prior["minutes"] >= MIN_MINUTES_FOR_RATE)

    return {
        rate: (prior[stat] / minutes * FULL_MATCH).set_axis(prior["player_key"])
        for rate, stat in RATE_COLUMNS.items()
        if stat in prior.columns
    }


def _position_means(
    observed: pd.DataFrame,
    totals: pd.DataFrame,
    prior_rates: dict[str, pd.Series] | None = None,
) -> dict[str, dict[str, float]]:
    """The last-resort prior: what a typical player in this position does.

    Used for anyone without a previous Premier League season — a new signing,
    or most of a promoted squad. Averaged over this season's regulars: players
    with at least REGULAR_SHARE of the minutes the busiest player has had, so
    it is defined from the first gameweek on. (It used to require 500 minutes,
    which nobody has before Gameweek 6, so for five weeks every new player's
    rates were pulled toward zero.) Before a ball is kicked there are no
    regulars, and the mean of last season's rates for players in the same
    position stands in.
    """
    means: dict[str, dict[str, float]] = {}
    busiest = float(totals["minutes"].max()) if len(totals) else 0.0
    regular = (totals["minutes"] > 0) & (totals["minutes"] >= REGULAR_SHARE * busiest)

    for rate in RATE_COLUMNS:
        last_season = None
        if prior_rates is not None and rate in prior_rates:
            last_season = totals["player_key"].map(prior_rates[rate])

        by_position = {}
        for position in POSITIONS:
            in_position = totals["position"] == position
            values = observed.loc[in_position & regular, rate].dropna()
            if values.empty and last_season is not None:
                values = last_season[in_position].dropna()
            by_position[position] = float(values.mean()) if len(values) else 0.0
        means[rate] = by_position

    return means


# How quickly this season's minutes outweigh last season's, for playing time
# only. Deliberately far shorter than the threshold used for scoring rates,
# and the reason is not statistical but footballing: a scoring rate is a
# property of the player and carries over, while a *role* is a property of
# this squad in this month. A competitor gets injured, a signing arrives, a
# manager changes his mind — and last August stops describing who starts.
#
# The value is chosen by sweeping it through the backtest, not by feel.
PLAYING_TIME_MINUTES = 180


def playing_time(
    rates: pd.DataFrame,
    team_matches: pd.Series | None = None,
    season_matches: int = 38,
    threshold: int = PLAYING_TIME_MINUTES,
) -> pd.DataFrame:
    """Estimate the chance of starting, and of appearing at all.

    Counted against **that player's own club's** matches, not the league's.
    Getting this wrong is not a rounding error: in the second gameweek of a
    season one club has played and nineteen have not, and dividing everybody by
    the same number tells you that every player at those nineteen clubs has a
    two per cent chance of starting. The scout then recommends eleven players
    from the one team that happened to kick off on Friday.

    Where a club has played nothing, there is no current evidence and the
    answer comes entirely from last season — which is exactly what shrinking
    against a prior does when the observed sample is empty.

    The minutes model in src/models/minutes.py is the better instrument and is
    validated across four seasons, but it reads rolling per-gameweek features
    that most players do not have until a few gameweeks in. This is what stands
    in until they do.

    Args:
        rates: Output of player_rates().
        team_matches: Matches played, indexed by team. Missing teams are
            treated as having played none.
        season_matches: Matches in a full season, for scaling the prior.
        threshold: Minutes at which this season and last carry equal weight.

    Returns:
        The frame with `p60`, `p_play` and `team_matches`.
    """
    frame = rates.copy()

    played = (
        frame["team"].map(team_matches).fillna(0)
        if team_matches is not None
        else pd.Series(0, index=frame.index)
    )
    frame["team_matches"] = played.astype(int)

    # Observed: how often they have started, and what share of the minutes
    # available to them they have taken. NaN where the club has not played.
    available = (played * FULL_MATCH).where(played > 0)
    share = (frame["minutes"] / available).clip(0, 1)
    started = (frame["starts"] / played.where(played > 0)).clip(0, 1)
    observed = 0.65 * started + 0.35 * share

    # Prior: the share of last season they were on the pitch for. A player with
    # no last season either — a new signing — falls back to their position's
    # average, which is deliberately unexciting rather than zero.
    prior_minutes = frame.get("prior_minutes")
    if prior_minutes is None:
        prior_minutes = pd.Series(np.nan, index=frame.index)

    prior = (prior_minutes / (season_matches * FULL_MATCH)).clip(0, 1)
    position_prior = frame["position"].map(prior.groupby(frame["position"]).mean()).astype(float)
    prior = prior.fillna(position_prior).fillna(0.3)

    # Weighted by the minutes that were *available* to them, not the minutes
    # they played. A starting probability is a proportion, and its sample size
    # is the opportunities: a player left out of four matches has four matches
    # of evidence against him, not none. Weighting by minutes played meant a
    # benched player never accumulated any, and kept last season's standing
    # indefinitely.
    frame["p60"] = shrink(observed, available.fillna(0), prior, threshold).clip(0.02, 0.97)
    frame["p_play"] = (frame["p60"] + 0.15).clip(0.03, 0.99)

    return frame


def attach_context(
    fixtures: pd.DataFrame, rates: pd.DataFrame, strength: pd.DataFrame
) -> pd.DataFrame:
    """Join players to their upcoming fixtures and both sides' quality.

    Args:
        fixtures: One row per team per upcoming match, with `team`, `opponent`,
            `is_home`, `round`.
        rates: Output of playing_time().
        strength: Output of src.features.teams.team_strength().

    Returns:
        One row per player per fixture, ready for expected_points().
    """
    if fixtures.empty or rates.empty:
        return pd.DataFrame()

    quality = strength.set_index("team")[["xg", "xgc"]]

    frame = rates.merge(fixtures, on="team", how="inner")
    frame["team_xg"] = frame["team"].map(quality["xg"])
    frame["team_xgc"] = frame["team"].map(quality["xgc"])
    frame["opponent_xg"] = frame["opponent"].map(quality["xg"])
    frame["opponent_xgc"] = frame["opponent"].map(quality["xgc"])

    # A promoted side has no history under this name. The league average is a
    # fairer starting point than dropping them from the scout entirely.
    for column in ["team_xg", "opponent_xg"]:
        frame[column] = frame[column].fillna(strength["xg"].mean())
    for column in ["team_xgc", "opponent_xgc"]:
        frame[column] = frame[column].fillna(strength["xgc"].mean())

    return frame


# --- The season in progress ------------------------------------------------
#
# The functions above work on any canonical frame. These read the live tables
# and hand back exactly that shape, so the scout that ships is the scout that
# was back-tested.

# Matches of the current season before its team quality is trusted over last
# season's. Six is the same window the rolling team average uses.
TEAM_BLEND_MATCHES = 6


def load_current(conn: object) -> pd.DataFrame:
    """Per-player-per-match rows for the season in progress.

    `team` is the club the player played for *in that match*, read from the
    fixture — not the club he is at now. Labelling rows with the current club
    filed a summer signing's matches for his old side under his new one: Man
    City appeared to have played nine matches in five gameweeks, so every
    regular starter there looked like he had missed four, and fixtures with
    rows under three clubs dropped out of team strength entirely. Anything
    wanting the club a player will play for next reads the roster instead.
    """
    return pd.read_sql(
        """
        SELECT 'current' AS season,
               g.player_id AS player_key,
               p.position, t.name AS team,
               g.round, g.fixture_id AS fixture, g.minutes, g.was_home,
               g.expected_goals, g.expected_assists, g.defensive_contribution,
               g.saves, g.bonus, g.goals_scored, g.total_points
        FROM player_gameweeks g
        JOIN players p ON p.id = g.player_id
        JOIN fixtures f ON f.id = g.fixture_id
        LEFT JOIN teams t
          ON t.id = CASE WHEN g.was_home = 1 THEN f.team_h ELSE f.team_a END
        """,
        conn,
    )


def load_prior(conn: object, season_name: str) -> pd.DataFrame:
    """Last season's totals per player, as a prior for their rates.

    Keyed on the current player id, because player_seasons comes from each
    player's own history — no name matching, no id reuse problem.
    """
    return pd.read_sql(
        """
        SELECT player_id AS player_key, minutes, expected_goals, expected_assists,
               defensive_contribution, saves, bonus
        FROM player_seasons WHERE season_name = ?
        """,
        conn,
        params=(season_name,),
    )


def blend_strength(
    current: pd.DataFrame, prior: pd.DataFrame, matches: int = TEAM_BLEND_MATCHES
) -> pd.DataFrame:
    """Blend this season's team quality with last season's.

    In August a team has played once, and one match of expected goals is not a
    description of a side. Last season is — right up until this season starts
    disagreeing with it, which is what the weighting handles. A promoted club
    has no prior at all and keeps its own thin numbers.

    Args:
        current: team_strength() over the season in progress.
        prior: team_strength() over the previous season.
        matches: Matches at which the two carry equal weight.

    Returns:
        One row per team with blended `xg`, `xgc`, plus this season's `points`,
        `played`, `unbeaten` and `winless`, which describe form rather than
        quality and are never borrowed from last year.
    """
    if current.empty:
        return prior.assign(played=0.0, points=float("nan"), unbeaten=0, winless=0)
    if prior.empty:
        return current

    merged = current.merge(
        prior[["team", "xg", "xgc"]], on="team", how="outer", suffixes=("", "_prior")
    )

    played = merged["played"].fillna(0)
    weight = played / (played + matches)

    for column in ["xg", "xgc"]:
        own = merged[column]
        last = merged[f"{column}_prior"]
        # A promoted side has no prior and keeps its own figure; a relegated
        # one is not in `current` and keeps last season's until it plays.
        blended = weight * own.fillna(last) + (1 - weight) * last.fillna(own)
        merged[column] = blended.fillna(own).fillna(last)

    merged["played"] = played
    for column in ["unbeaten", "winless"]:
        merged[column] = merged[column].fillna(0).astype(int)

    return merged.drop(columns=["xg_prior", "xgc_prior"])


def upcoming_fixtures(conn: object, horizon: int) -> pd.DataFrame:
    """The next `horizon` gameweeks of fixtures, one row per team per match.

    Starts at the next deadline (see STILL_TO_PICK). A gameweek under way is
    skipped even though some of it is unplayed: its teams are locked, and FPL
    can leave its matches unfinished for a day or two after the last whistle.
    """
    fixtures = _load_fixtures(conn, f"f.finished = 0 AND {STILL_TO_PICK.format(event='f.event')}")

    if fixtures.empty:
        return _team_fixtures(fixtures)

    rounds = sorted(fixtures["round"].unique())[:horizon]
    return _team_fixtures(fixtures[fixtures["round"].isin(rounds)])


def gameweek_fixtures(conn: object, gameweek: int) -> pd.DataFrame:
    """Every fixture in one gameweek, played or not, in upcoming_fixtures' shape.

    Replaying the scout against a finished gameweek needs its fixtures exactly
    as the scout would have seen them beforehand — who plays whom, and where —
    without any of the results.
    """
    return _team_fixtures(_load_fixtures(conn, "f.event = ?", (gameweek,)))


def _load_fixtures(conn: object, where: str, params: tuple = ()) -> pd.DataFrame:
    """Fixtures with team names, filtered by a trusted WHERE clause."""
    return pd.read_sql(
        f"""
        SELECT f.event AS round, f.id AS fixture, f.kickoff_time,
               h.name AS home, a.name AS away,
               f.team_h_difficulty, f.team_a_difficulty, f.finished
        FROM fixtures f
        JOIN teams h ON h.id = f.team_h
        JOIN teams a ON a.id = f.team_a
        WHERE f.event IS NOT NULL AND {where}
        ORDER BY f.event, f.kickoff_time
        """,
        conn,
        params=params,
    )


def _team_fixtures(fixtures: pd.DataFrame) -> pd.DataFrame:
    """One row per team per fixture — each match seen from both sides."""
    columns = ["team", "opponent", "is_home", "round", "difficulty", "kickoff_time", "fixture"]

    if fixtures.empty:
        return pd.DataFrame(columns=columns)

    home = fixtures.rename(
        columns={"home": "team", "away": "opponent", "team_h_difficulty": "difficulty"}
    ).assign(is_home=1)
    away = fixtures.rename(
        columns={"away": "team", "home": "opponent", "team_a_difficulty": "difficulty"}
    ).assign(is_home=0)

    return pd.concat([home[columns], away[columns]], ignore_index=True).sort_values(
        ["round", "kickoff_time"]
    )
