# Data dictionary

Reference for fields pulled from the FPL API. Updated as we add new data sources.

## Read this first: the pre-season trap

Between the end of one season and the first kickoff of the next, `bootstrap-static`
still serves **last season's** totals. Verified on 2026-08-18, three days before
GW1: player 1 showed `total_points: 162` and `minutes: 3330`, which exactly match
that player's 2025/26 row in `history_past`.

So during pre-season:

| Field | What it actually contains |
|---|---|
| `total_points`, `minutes`, `goals_scored`, all season aggregates | Last season's values, not this season's |
| `form`, `points_per_game` | Last season's values |
| `history` (element-summary) | **Empty** — no per-gameweek data exists yet |
| `history_past` (element-summary) | Up to 5 previous seasons, season totals only |
| `events[].finished` | All `false` |

The practical consequence: **`player_gameweeks` is empty until GW1 finishes**, so
there is nothing to train a per-gameweek model on yet. Do not read a zero row
count there as a pipeline bug.

Always check `events` for `is_current` / `finished` before trusting any aggregate
as "this season".

## Source: `/bootstrap-static/`

### `elements` (players)

| Field | Type | Description |
|---|---|---|
| `id` | int | Unique player ID within the FPL system |
| `web_name` | str | Display name (e.g. "Haaland") |
| `team` | int | Team ID (FK to `teams`) |
| `element_type` | int | Position: 1=GK, 2=DEF, 3=MID, 4=FWD |
| `now_cost` | int | Current price in tenths (e.g. 155 = 15.5m) |
| `total_points` | int | Total FPL points this season |
| `minutes` | int | Total minutes played |
| `goals_scored` | int | Goals scored |
| `assists` | int | Assists |
| `clean_sheets` | int | Clean sheets |
| `goals_conceded` | int | Goals conceded |
| `selected_by_percent` | str | Ownership percentage (e.g. "74.2") — **stored as REAL** |
| `form` | str | Average points per game over recent gameweeks |
| `points_per_game` | str | Average points per game this season |
| `ict_index` | str | Influence + Creativity + Threat composite |
| `expected_goals` | str | xG — expected goals based on shot quality |
| `expected_assists` | str | xA — expected assists based on chance creation |
| `expected_goal_involvements` | str | xGI — xG + xA combined |
| `expected_goals_conceded` | str | xGC — expected goals conceded |
| `chance_of_playing_next_round` | int/null | 0-100 likelihood of playing, null if fully fit |
| `status` | str | a=available, d=doubtful, i=injured, s=suspended, u=unavailable |

### `teams`

| Field | Type | Description |
|---|---|---|
| `id` | int | Unique team ID |
| `name` | str | Full team name |
| `short_name` | str | 3-letter abbreviation |
| `strength` | int | Overall team strength rating (1-5) |
| `strength_overall_home` | int | Home strength rating |
| `strength_overall_away` | int | Away strength rating |
| `strength_attack_home` | int | Home attacking strength |
| `strength_attack_away` | int | Away attacking strength |
| `strength_defence_home` | int | Home defensive strength |
| `strength_defence_away` | int | Away defensive strength |

### `events` (gameweeks)

| Field | Type | Description |
|---|---|---|
| `id` | int | Gameweek number |
| `deadline_time` | str | ISO datetime of the GW deadline |
| `finished` | bool | Whether all fixtures in this GW are complete |
| `average_entry_score` | int | Average points scored by all managers |
| `highest_score` | int | Highest individual score this GW |

## Source: `/fixtures/`

| Field | Type | Description |
|---|---|---|
| `id` | int | Fixture ID |
| `event` | int | Gameweek number |
| `team_h` | int | Home team ID |
| `team_a` | int | Away team ID |
| `team_h_score` | int/null | Home team goals (null if not played) |
| `team_a_score` | int/null | Away team goals (null if not played) |
| `team_h_difficulty` | int | Fixture difficulty for home team (1-5) |
| `team_a_difficulty` | int | Fixture difficulty for away team (1-5) |

## Source: `/element-summary/{id}/`

### `history` (past gameweek performances for a player)

| Field | Type | Description |
|---|---|---|
| `round` | int | Gameweek number |
| `total_points` | int | Points scored in this GW |
| `minutes` | int | Minutes played |
| `goals_scored` | int | Goals this GW |
| `assists` | int | Assists this GW |
| `clean_sheets` | int | Clean sheet this GW (0 or 1) |
| `bonus` | int | Bonus points (0-3) |
| `bps` | int | Bonus points system score |
| `influence` | str | Influence score |
| `creativity` | str | Creativity score |
| `threat` | str | Threat score |
| `expected_goals` | str | xG this GW |
| `expected_assists` | str | xA this GW |
| `value` | int | Player price this GW (in tenths) |
| `selected` | int | Number of managers who owned the player |
| `opponent_team` | int | Opponent team ID |
| `was_home` | bool | Whether the player was playing at home |

### `fixtures` (upcoming fixtures for a player)

| Field | Type | Description |
|---|---|---|
| `event` | int | Gameweek number |
| `difficulty` | int | Fixture difficulty (1-5) |
| `team_h` | int | Home team ID |
| `team_a` | int | Away team ID |
| `is_home` | bool | Whether the player's team is at home |

## Notes

- Price fields are in tenths: divide by 10 for the display price (e.g. 155 → 15.5)
- String number fields (form, ict_index, expected_goals, etc.) need casting to float
- `chance_of_playing_next_round` being null means fully fit (not zero)
- Fixture difficulty is relative and recalculated by FPL throughout the season


## Type corrections applied by the pipeline

The API sends these as JSON **strings** even though they are numbers. Every one is
converted with `pd.to_numeric()` in `src/ingestion/transform.py` and stored as
`REAL` in SQLite:

`selected_by_percent`, `form`, `points_per_game`, `value_form`, `value_season`,
`influence`, `creativity`, `threat`, `ict_index`, `expected_goals`,
`expected_assists`, `expected_goal_involvements`, `expected_goals_conceded`,
`ep_this`, `ep_next`

Why it matters: string comparison makes `"9" > "10"` true, `.describe()` skips
text columns silently, and scikit-learn refuses to fit on them.

## Database tables

Defined in `src/ingestion/schema.sql`. The pipeline writes with
`INSERT OR REPLACE`, so re-running it is idempotent.

| Table | Grain | Source | Notes |
|---|---|---|---|
| `teams` | one row per club | `bootstrap-static.teams` | Includes strength ratings and live league position |
| `gameweeks` | one row per GW (38) | `bootstrap-static.events` | Deadlines, finished flags |
| `players` | one row per player | `bootstrap-static.elements` | Current snapshot, overwritten each pull. `snapshot_at` records the pull time |
| `fixtures` | one row per match (380) | `/fixtures/` | Scores, difficulty ratings. Nested `stats` is dropped |
| `player_gameweeks` | one row per player per match | `/element-summary/{id}/.history` | **The training table.** Empty until GW1 finishes |
| `player_seasons` | one row per player per past season | `/element-summary/{id}/.history_past` | Season totals for up to 5 previous seasons |

### Derived columns (not in the API)

| Column | Table | Derivation |
|---|---|---|
| `position` | `players` | `element_type` mapped: 1=GKP, 2=DEF, 3=MID, 4=FWD |
| `price` | `players` | `now_cost / 10` — the API stores tenths of a million |
| `full_name` | `players` | `first_name` + `second_name` |
| `team_id` | `players` | Renamed from `team` for clarity |
| `snapshot_at` | `players` | UTC timestamp of the pull, for provenance |
| `fixture_id` | `player_gameweeks` | Renamed from the API's `fixture` |
| `player_id` | `player_gameweeks`, `player_seasons` | Added — history rows do not carry the player id |

### Why `player_gameweeks` is keyed on (player_id, fixture_id)

Not on `(player_id, round)`. FPL has **double gameweeks**, where a team plays twice
in one gameweek. Keying on the round would silently overwrite the first match with
the second. Keying on the fixture keeps both rows, which is correct.

### Per-90 columns

`expected_goals_per_90`, `expected_assists_per_90`, `defensive_contribution_per_90`
and friends are usually better model features than raw season totals, because a
total punishes a player for having played fewer minutes rather than for playing
worse. Use them alongside a minutes-reliability feature, not instead of one.

## Export: `luck.json`

Written by `python -m scripts.luck export`; read by the luck page. Two views,
`season` and `recent` (the last six finished gameweeks). Outfield players with
270+ minutes only, and only the ten furthest above and below expectation per
position — the page never needs the rest.

| Field | Meaning |
|---|---|
| `points` | Points from goals and assists only, with positional goal values |
| `xPoints` | The same, from xG and rescaled xA |
| `xa` / `xaFpl` | Expected assists as published / scaled by `assistRatio` (FPL assists per xA, measured on the archive) |
| `gap` | `points − xPoints` |
| `p` | Tail probability in the direction of the gap: the chance of doing at least this well (or badly) from these chances |
| `teams[].xCleanSheets` | Σ e^−xGC over matches — computed per match, never from the average |
| `teams[].rank*` | League ranks per match played, 1 = best; ties share the lower rank |
| `evidence` | Copied from `luck_evidence.json`, the committed history test (see model-log Experiment 4) |

## Store: `data/formations/{season}.json`

Real starting lineups, one match to a line, committed. Written by
`python -m src.ingestion.match_lineups`, which asks the Premier League's match
feed for finished matches it does not have yet. The feed is undocumented, so a
match is kept only if both sides are eleven different players with one keeper,
in lines that spell the formation.

| Field | Meaning |
|---|---|
| `code` | The match, as `fixtures.code` |
| `round` | Gameweek |
| `kickoff` | UTC kick-off time; the order matches are read in |
| `teams` | Keyed by `teams.code` |
| `teams.*.formation` | For example `4-2-3-1`, keeper left out |
| `teams.*.lines` | `players.code` by line, keeper first, each line from the team's own right to its left |

Codes stay with a player or club across seasons; FPL ids do not. Past seasons,
needed only for the back-test, go to `data/raw/formations/` with
`--season 2025-26` and are not committed.
