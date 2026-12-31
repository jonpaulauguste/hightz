-- FPL Predictor — SQLite schema
--
-- Design notes:
--   * Every table has an explicit PRIMARY KEY so re-running the pipeline
--     updates rows instead of duplicating them (see INSERT OR REPLACE).
--   * Numeric-looking fields the API sends as strings ("12.3") are stored as
--     REAL here — the conversion happens in transform.py, not at read time.
--   * Foreign keys are declared for documentation and integrity. SQLite only
--     enforces them when `PRAGMA foreign_keys = ON`, which database.py sets.

CREATE TABLE IF NOT EXISTS teams (
    id                    INTEGER PRIMARY KEY,
    code                  INTEGER,
    name                  TEXT NOT NULL,
    short_name            TEXT NOT NULL,
    strength              INTEGER,
    strength_overall_home INTEGER,
    strength_overall_away INTEGER,
    strength_attack_home  INTEGER,
    strength_attack_away  INTEGER,
    strength_defence_home INTEGER,
    strength_defence_away INTEGER,
    pulse_id              INTEGER,
    -- Live league table. All zero pre-season; useful as form context in-season.
    played                INTEGER,
    win                   INTEGER,
    draw                  INTEGER,
    loss                  INTEGER,
    points                INTEGER,
    position              INTEGER
);

CREATE TABLE IF NOT EXISTS gameweeks (
    id                  INTEGER PRIMARY KEY,
    name                TEXT NOT NULL,
    deadline_time       TEXT,
    finished            INTEGER,
    is_current          INTEGER,
    is_next             INTEGER,
    is_previous         INTEGER,
    data_checked        INTEGER,
    deadline_time_epoch INTEGER,
    average_entry_score INTEGER,
    highest_score       INTEGER,
    most_selected       INTEGER,
    most_captained      INTEGER,
    most_transferred_in INTEGER,
    top_element         INTEGER,
    transfers_made      INTEGER
);

-- Current snapshot of every player. Overwritten on each pull — this table is
-- "now", not history. Per-gameweek history lives in player_gameweeks.
CREATE TABLE IF NOT EXISTS players (
    id                           INTEGER PRIMARY KEY,
    code                         INTEGER,
    web_name                     TEXT NOT NULL,
    first_name                   TEXT,
    second_name                  TEXT,
    full_name                    TEXT,
    team_id                      INTEGER REFERENCES teams(id),
    element_type                 INTEGER,
    position                     TEXT,
    now_cost                     INTEGER,
    price                        REAL,
    status                       TEXT,
    chance_of_playing_next_round REAL,
    selected_by_percent          REAL,
    form                         REAL,
    points_per_game              REAL,
    total_points                 INTEGER,
    minutes                      INTEGER,
    starts                       INTEGER,
    goals_scored                 INTEGER,
    assists                      INTEGER,
    clean_sheets                 INTEGER,
    goals_conceded               INTEGER,
    own_goals                    INTEGER,
    penalties_saved              INTEGER,
    penalties_missed             INTEGER,
    yellow_cards                 INTEGER,
    red_cards                    INTEGER,
    saves                        INTEGER,
    bonus                        INTEGER,
    bps                          INTEGER,
    influence                    REAL,
    creativity                   REAL,
    threat                       REAL,
    ict_index                    REAL,
    expected_goals               REAL,
    expected_assists             REAL,
    expected_goal_involvements   REAL,
    expected_goals_conceded      REAL,
    -- Defensive contribution scoring (tackles, recoveries, CBI)
    defensive_contribution       INTEGER,
    tackles                      INTEGER,
    recoveries                   INTEGER,
    clearances_blocks_interceptions INTEGER,
    -- Per-90 rates. Far better model features than raw totals, because they
    -- do not punish a player simply for having played fewer minutes.
    expected_goals_per_90        REAL,
    expected_assists_per_90      REAL,
    expected_goal_involvements_per_90 REAL,
    expected_goals_conceded_per_90 REAL,
    goals_conceded_per_90        REAL,
    clean_sheets_per_90          REAL,
    saves_per_90                 REAL,
    starts_per_90                REAL,
    defensive_contribution_per_90 REAL,
    -- Set pieces: 1 is first choice. More routes to points than open play
    -- alone: a penalty taker can score against anyone, which is why nobody
    -- benches one for a fixture, and corners and free kicks are assists and
    -- goals that do not depend on how the team is playing.
    penalties_order              INTEGER,
    direct_freekicks_order       INTEGER,
    corners_and_indirect_freekicks_order INTEGER,
    -- Availability. 'news' is where injuries and suspensions are announced.
    news                         TEXT,
    news_added                   TEXT,
    chance_of_playing_this_round REAL,
    -- Price and transfer momentum — drives price changes, and a decent proxy
    -- for what the crowd expects to happen next.
    event_points                 INTEGER,
    cost_change_event            INTEGER,
    cost_change_start            INTEGER,
    transfers_in_event           INTEGER,
    transfers_out_event          INTEGER,
    -- FPL's own price-change figures: percent of the way to a change (100 rises,
    -- -100 falls), where it expects that to be at the next one, and its call
    -- from -5 (very likely to drop) to 5 (very likely to rise).
    price_change_percent         REAL,
    price_change_projected       REAL,
    price_change_likelihood      INTEGER,
    price_change_locked_until    TEXT,
    price_change_calibrating     INTEGER,
    value_form                   REAL,
    value_season                 REAL,
    ep_this                      REAL,
    ep_next                      REAL,
    team_code                    INTEGER,
    in_dreamteam                 INTEGER,
    dreamteam_count              INTEGER,
    -- Provenance: which pull produced this row. Vital when debugging a model
    -- trained on data you can no longer reproduce.
    snapshot_at                  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);
CREATE INDEX IF NOT EXISTS idx_players_position ON players(position);

CREATE TABLE IF NOT EXISTS fixtures (
    id                 INTEGER PRIMARY KEY,
    code               INTEGER,
    event              INTEGER REFERENCES gameweeks(id),  -- NULL until scheduled
    kickoff_time       TEXT,
    team_h             INTEGER REFERENCES teams(id),
    team_a             INTEGER REFERENCES teams(id),
    team_h_score       INTEGER,
    team_a_score       INTEGER,
    team_h_difficulty  INTEGER,
    team_a_difficulty  INTEGER,
    started            INTEGER,
    finished           INTEGER,
    minutes            INTEGER
);

CREATE INDEX IF NOT EXISTS idx_fixtures_event ON fixtures(event);

-- THE training table. One row per player per match played.
-- Empty until the first gameweek finishes — the API publishes no per-gameweek
-- history before then.
CREATE TABLE IF NOT EXISTS player_gameweeks (
    player_id                  INTEGER NOT NULL REFERENCES players(id),
    fixture_id                 INTEGER NOT NULL REFERENCES fixtures(id),
    round                      INTEGER,
    opponent_team              INTEGER REFERENCES teams(id),
    was_home                   INTEGER,
    kickoff_time               TEXT,
    minutes                    INTEGER,
    total_points               INTEGER,
    starts                     INTEGER,
    goals_scored               INTEGER,
    assists                    INTEGER,
    clean_sheets               INTEGER,
    goals_conceded             INTEGER,
    own_goals                  INTEGER,
    penalties_saved            INTEGER,
    penalties_missed           INTEGER,
    yellow_cards               INTEGER,
    red_cards                  INTEGER,
    saves                      INTEGER,
    bonus                      INTEGER,
    bps                        INTEGER,
    influence                  REAL,
    creativity                 REAL,
    threat                     REAL,
    ict_index                  REAL,
    expected_goals             REAL,
    expected_assists           REAL,
    expected_goal_involvements REAL,
    expected_goals_conceded    REAL,
    defensive_contribution     INTEGER,
    tackles                    INTEGER,
    recoveries                 INTEGER,
    clearances_blocks_interceptions INTEGER,
    value                      INTEGER,
    selected                   INTEGER,
    transfers_in               INTEGER,
    transfers_out              INTEGER,
    transfers_balance          INTEGER,
    -- A player can face the same fixture only once, so this pair is unique.
    -- Double gameweeks give a player two rows with different fixture_ids,
    -- which is exactly right.
    PRIMARY KEY (player_id, fixture_id)
);

CREATE INDEX IF NOT EXISTS idx_pgw_round ON player_gameweeks(round);
CREATE INDEX IF NOT EXISTS idx_pgw_player ON player_gameweeks(player_id);

-- Season totals for previous seasons, from element-summary history_past.
-- Not per-gameweek, but it is the only multi-season data the API exposes.
CREATE TABLE IF NOT EXISTS player_seasons (
    player_id                  INTEGER NOT NULL REFERENCES players(id),
    season_name                TEXT NOT NULL,
    element_code               INTEGER,
    start_cost                 INTEGER,
    end_cost                   INTEGER,
    total_points               INTEGER,
    minutes                    INTEGER,
    starts                     INTEGER,
    goals_scored               INTEGER,
    assists                    INTEGER,
    clean_sheets               INTEGER,
    goals_conceded             INTEGER,
    own_goals                  INTEGER,
    penalties_saved            INTEGER,
    penalties_missed           INTEGER,
    yellow_cards               INTEGER,
    red_cards                  INTEGER,
    saves                      INTEGER,
    bonus                      INTEGER,
    bps                        INTEGER,
    influence                  REAL,
    creativity                 REAL,
    threat                     REAL,
    ict_index                  REAL,
    expected_goals             REAL,
    expected_assists           REAL,
    expected_goal_involvements REAL,
    expected_goals_conceded    REAL,
    defensive_contribution     INTEGER,
    tackles                    INTEGER,
    recoveries                 INTEGER,
    clearances_blocks_interceptions INTEGER,
    PRIMARY KEY (player_id, season_name)
);

-- Per-gameweek history for *completed past seasons*, imported from the
-- community archive rather than the FPL API, which serves per-gameweek history
-- only for the season in progress.
--
-- Kept in its own table rather than merged into player_gameweeks for two
-- reasons. First, provenance: these rows come from a third party and a model
-- trained on them should be able to say so. Second, identity: FPL reassigns
-- element ids every season, so `element` here is unique only within a season
-- and cannot be joined to players(id) the way player_gameweeks can.
CREATE TABLE IF NOT EXISTS player_gameweek_history (
    season                     TEXT NOT NULL,
    element                    INTEGER NOT NULL,
    fixture                    INTEGER NOT NULL,
    round                      INTEGER,
    name                       TEXT,
    position                   TEXT,
    team                       TEXT,
    opponent_team              INTEGER,
    was_home                   INTEGER,
    kickoff_time               TEXT,
    minutes                    INTEGER,
    starts                     INTEGER,
    total_points               INTEGER,
    goals_scored               INTEGER,
    assists                    INTEGER,
    clean_sheets               INTEGER,
    goals_conceded             INTEGER,
    own_goals                  INTEGER,
    penalties_saved            INTEGER,
    penalties_missed           INTEGER,
    yellow_cards               INTEGER,
    red_cards                  INTEGER,
    saves                      INTEGER,
    bonus                      INTEGER,
    bps                        INTEGER,
    influence                  REAL,
    creativity                 REAL,
    threat                     REAL,
    ict_index                  REAL,
    expected_goals             REAL,
    expected_assists           REAL,
    expected_goal_involvements REAL,
    expected_goals_conceded    REAL,
    defensive_contribution     INTEGER,
    tackles                    INTEGER,
    recoveries                 INTEGER,
    clearances_blocks_interceptions INTEGER,
    value                      INTEGER,
    selected                   INTEGER,
    transfers_in               INTEGER,
    transfers_out              INTEGER,
    transfers_balance          INTEGER,
    -- Element ids are reassigned between seasons, so the season is part of the
    -- key. Within a season a player meets each fixture once.
    PRIMARY KEY (season, element, fixture)
);

CREATE INDEX IF NOT EXISTS idx_pgwh_season_round ON player_gameweek_history(season, round);
CREATE INDEX IF NOT EXISTS idx_pgwh_element ON player_gameweek_history(season, element);
