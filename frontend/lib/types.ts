/** Shapes of the JSON exports produced by scripts/export_data.py. */

export type Position = "GKP" | "DEF" | "MID" | "FWD";

export interface Player {
  id: number;
  /** Player asset code — drives the photo URL. Not the same as `id`. */
  code: number;
  web_name: string;
  full_name: string;
  position: Position;
  team: string;
  /** Club asset code, for the badge. */
  team_code: number;

  price: number;
  selected_by_percent: number;
  status: string;
  news: string | null;
  news_added: string | null;
  chance_of_playing_next_round: number | null;

  total_points: number;
  points_per_game: number;
  form: number;
  minutes: number;
  starts: number;
  starts_per_90: number;

  goals_scored: number;
  assists: number;
  clean_sheets: number;
  clean_sheets_per_90: number;
  goals_conceded: number;
  saves: number;
  saves_per_90: number;
  bonus: number;
  bps: number;

  influence: number;
  creativity: number;
  threat: number;
  ict_index: number;

  expected_goals: number;
  expected_assists: number;
  expected_goal_involvements: number;
  expected_goals_conceded: number;
  expected_goals_per_90: number;
  expected_assists_per_90: number;
  expected_goal_involvements_per_90: number;
  expected_goals_conceded_per_90: number;

  defensive_contribution: number;
  defensive_contribution_per_90: number;
  tackles: number;
  recoveries: number;
  clearances_blocks_interceptions: number;

  /** Naive per-gameweek projection over the planning horizon. Not a model. */
  proj?: number[];
  /** 1 for his club's first-choice penalty taker; null if not on the list. */
  penalties_order?: number | null;
  direct_freekicks_order?: number | null;
  corners_and_indirect_freekicks_order?: number | null;

  /* Last season's totals, carried alongside this season's.
     Season totals reset in August, so without these every rate-based page
     is empty until a few gameweeks have been played. See lib/blend.ts. */
  last_minutes?: number;
  /**
   * How much last season still counts, 1 in August fading to 0 by mid-season.
   * Set on the server from the season clock (lib/data.ts, lib/blend.ts).
   */
  last_weight?: number;
  last_starts?: number;
  last_total_points?: number;
  last_goals_scored?: number;
  last_assists?: number;
  last_expected_goals?: number;
  last_expected_assists?: number;
  last_defensive_contribution?: number;
  last_saves?: number;
  last_bonus?: number;
  last_clean_sheets?: number;
  last_influence?: number;
  last_creativity?: number;
  last_threat?: number;
}

export interface Team {
  id: number;
  /** Club asset code — drives the badge URL. Not the same as `id`. */
  code: number;
  name: string;
  short_name: string;
  strength: number;
  strength_overall_home: number;
  strength_overall_away: number;
  strength_attack_home: number;
  strength_attack_away: number;
  strength_defence_home: number;
  strength_defence_away: number;
  played: number;
  win: number;
  draw: number;
  loss: number;
  points: number;
  position: number;
}

export interface Fixture {
  id: number;
  event: number | null;
  kickoff_time: string | null;
  finished: number;
  home: string;
  away: string;
  team_h_score: number | null;
  team_a_score: number | null;
  team_h_difficulty: number;
  team_a_difficulty: number;
}

export interface Gameweek {
  id: number;
  name: string;
  deadline_time: string;
  finished: number;
  is_current: number;
  is_next: number;
  is_previous: number;
}

export interface Manifest {
  generated_at: string;
  counts: Record<string, number>;
}

/** One team's fixture in one gameweek, as the ticker needs it. */
export interface TickerCell {
  opponent: string;
  isHome: boolean;
  difficulty: number;
}

export interface Mover {
  id: number;
  web_name: string;
  team: string;
  position: Position;
  price: number;
  ownership: number;
  ownership_delta: number;
  net_transfer_delta: number;
  transfers_per_hour: number;
  cost_change_event: number;
}

export interface PriceWatch {
  generated_at: string;
  window_hours: number;
  window_from?: string;
  window_to?: string;
  snapshots: number;
  has_transfer_data: boolean;
  movers: Mover[];
  /** Tonight's forecast (Experiment 10); absent until enough nights to test it. */
  forecast?: PriceForecast | Record<string, never>;
}

/** One probability band and how often, walk-forward, it actually happened. */
export interface ForecastBand {
  from: number;
  to: number;
  called: number;
  observed: number | null;
}

export interface ForecastPlayer {
  id: number;
  web_name: string;
  team: string;
  position: string;
  price: number;
  probability: number;
  /** The measured hit rate of this probability's band. */
  observed: number | null;
}

export interface ForecastSide {
  players: ForecastPlayer[];
  /** Moves this way over the nights tested. */
  moves: number;
  /** Of those, how many the nightly top list named. */
  caught: number;
  /** ...and how many a list by transfer pressure alone named. */
  caught_by_pressure: number;
  bands: ForecastBand[];
}

export interface PriceForecast {
  as_of: string;
  nights_tested: number;
  top: number;
  rise: ForecastSide;
  fall: ForecastSide;
}

export interface ChipRule {
  id: number;
  name: string;
  type: string | null;
  start_event: number | null;
  stop_event: number | null;
}

/** The game's own rules, read from the FPL API rather than hardcoded. */
export interface Rules {
  budget: number;
  squad_size: number;
  starting_xi: number;
  max_per_club: number;
  max_free_transfers: number;
  chips: ChipRule[];
}

/** One player's case for selection, from scripts/scout.py. */
export interface ScoutPick {
  id: number;
  code: number;
  name: string;
  team: string;
  teamCode: number | null;
  position: Position;
  price: number;
  ownership: number;
  status: string;
  news: string;
  /** Expected points across the whole horizon. */
  xp: number;
  xpPerMatch: number;
  sources: {
    appearance: number;
    goals: number;
    assists: number;
    cleanSheet: number;
    defensive: number;
  };
  evidence: {
    p60: number;
    /** Did they start their club's most recent match? */
    startedLast?: boolean;
    /** Matches their club has played this season. */
    teamMatches?: number;
    xg90: number;
    xa90: number;
    dc90: number;
    minutes: number;
    teamXg: number | null;
    teamXgc: number | null;
    unbeaten: number;
    winless: number;
    /** The club's mean clean-sheet chance over the horizon's fixtures. */
    cleanSheetChance?: number;
    /** Where that ranks among the twenty clubs, 1 the best. */
    cleanSheetRank?: number;
    /** Matches at or over the defensive-contribution bar, and matches played. */
    defconHits?: number;
    defconMatches?: number;
    /** First-choice set-piece duties. */
    setPieces?: Array<"penalties" | "free kicks" | "corners">;
  };
  /** Ownership shelf: everyone's, a few people's, or nobody's. */
  band: "popular" | "spicy" | "differential";
  fixtures: Array<{
    round: number;
    opponent: string;
    isHome: boolean;
    difficulty: number;
    xp: number;
    /** The club's chance of a clean sheet in this fixture. */
    cleanSheet?: number;
  }>;
}

/** Each club's clean-sheet chance in each upcoming fixture (clean_sheets.json). */
export interface CleanSheets {
  generated_at: string;
  /** `p` is the chance of a clean sheet; `goals` the club's expected goals. */
  teams: Record<string, Array<{ round: number; opponent: string; isHome: boolean; p: number; goals?: number }>>;
}

export interface Scout {
  generated_at: string;
  horizon: number;
  gameweeks: number[];
  players: ScoutPick[];
}

/** One player on the luck page: attacking returns against their chances. */
export interface LuckPlayer {
  id: number;
  code: number;
  name: string;
  team: string;
  teamCode: number | null;
  position: Position;
  price: number;
  ownership: number;
  minutes: number;
  goals: number;
  xg: number;
  assists: number;
  /** Expected assists as measured. */
  xa: number;
  /** xA scaled to how generously the game awards assists. */
  xaFpl: number;
  /** Points from goals and assists. */
  points: number;
  /** Points those chances were worth. */
  xPoints: number;
  gap: number;
  /** Chance of doing at least this well (or this badly), given the chances. */
  p: number;
}

/** One club's clean sheets against what the chances they conceded predict. */
export interface LuckTeam {
  team: string;
  name: string;
  code: number;
  played: number;
  cleanSheets: number;
  xCleanSheets: number;
  gap: number;
  conceded: number;
  xgc: number;
  xgcPerMatch: number;
  concededPerMatch: number;
  /** 1 = conceded the fewest chances per match. */
  rankXgc: number;
  /** 1 = most clean sheets per match. */
  rankCleanSheets: number;
  rankConceded: number;
  p: number;
}

export interface LuckWindow {
  key: "season" | "recent";
  from: number;
  to: number;
  gameweeks: number;
  /** Players with enough minutes to be judged. */
  qualifying: number;
  unusualOver: number;
  unusualUnder: number;
  players: LuckPlayer[];
  teams: LuckTeam[];
}

export interface LuckDecile {
  decile: number;
  gap90: number;
  pts90: number;
  xpts90: number;
  pts90_next: number;
  n: number;
}

/** The history test behind the page's claims. Keys as the pipeline writes them. */
export interface LuckEvidence {
  seasons: string[];
  window: number;
  pairs: number;
  assist_ratio: number;
  corr_actual: number;
  corr_expected: number;
  persistence: number;
  carry_over: number;
  xpts_coef: number;
  gap_coef: number;
  gap_se: number;
  deciles: LuckDecile[];
  team_pairs: number;
  team_corr_actual: number;
  team_corr_expected: number;
  team_persistence: number;
}

export interface Luck {
  generated_at: string;
  minMinutes: number;
  assistRatio: number;
  recentWindow: number;
  windows: LuckWindow[];
  evidence: LuckEvidence;
}

/** One armband option for the next gameweek. */
export interface CaptainOption {
  id: number;
  code: number;
  name: string;
  team: string;
  teamCode: number | null;
  position: Position;
  price: number;
  ownership: number;
  /** Expected points for the gameweek, before the armband. */
  xp: number;
  /** Chance of double figures before the armband. */
  pHaul: number;
  /** Chance of two points or fewer. */
  pBlank: number;
  /** A good week: the 90th percentile of simulated points. */
  p90: number;
  fixtures: Array<{
    opponent: string;
    isHome: boolean;
    difficulty: number;
    /** Goals his team is expected to score in this match. */
    teamGoals: number;
    cleanSheet: number;
  }>;
  p60: number;
  xg90: number;
  xa90: number;
}

/** The Scout's captain against the crowd's, for one finished gameweek. */
export interface CaptainWeek {
  round: number;
  pick: string;
  pickPoints: number;
  crowd: string | null;
  crowdPoints: number | null;
  best: string | null;
  bestPoints: number | null;
}

export interface CaptainEvidence {
  seasons: string[];
  gameweeks: number;
  mean: { scout: number; most_owned: number; top_scorer: number; best: number };
  edge_over_most_owned: number;
  edge_se: number;
  scout_beats_most_owned: number;
  most_owned_beats_scout: number;
  calibration: Array<{ predicted: number; observed: number; n: number }>;
}

export interface Captain {
  generated_at: string;
  gameweek: number | null;
  haulLine: number;
  options: CaptainOption[];
  record: CaptainWeek[];
  evidence: CaptainEvidence;
}

/** One player's ownership inside a rank band, in percent of managers sampled. */
export interface EoPlayer {
  id: number;
  /** Effective ownership as it counted, after automatic subs. Can exceed 100. */
  eo: number;
  owned: number;
  /** Share who had him in their eleven once automatic subs were made. */
  starting: number;
  /** Share who gave him the armband. */
  captain: number;
  /** Share who picked him to start, before any automatic subs. */
  selected?: number;
  /** Effective ownership as managers chose it, before automatic subs. */
  intended?: number;
  /** His chance of playing, as FPL flagged it at the deadline (100 = fit). */
  chanceAtDeadline?: number;
  /** Next gameweek's effective ownership, projected by projectBand. */
  projected?: number;
  /** Next gameweek's share starting him, projected by projectBand. */
  projectedStarting?: number;
}

export interface EoBand {
  key: string;
  label: string;
  first: number;
  last: number;
  sampled: number;
  /** Share of managers playing each chip, by FPL chip name. */
  chips: Record<string, number>;
  /** The most-owned squad: keepers, defenders, midfielders, forwards. */
  template: number[];
  players: EoPlayer[];
}

export interface Eo {
  generated_at: string;
  gameweek: number;
  /** The sampled gameweek's deadline. */
  deadline?: string;
  totalManagers: number;
  scale: number;
  bands: EoBand[];
}

/** The little the ownership page needs to know about a player. */
export interface EoPlayerInfo {
  id: number;
  name: string;
  team: string;
  teamCode: number | null;
  position: Position;
  price: number;
  code: number;
}

/** One player in a predicted lineup. */
export interface LineupPlayer {
  id: number;
  name: string;
  code: number;
  position: Position;
  /** Chance he starts: recent starts times availability. */
  p: number;
  flag: boolean;
  news: string;
}

export interface LineupSide {
  team: string;
  name: string;
  code: number;
  /** DEF-MID-FWD in FPL's position classes, e.g. "4-5-1". */
  shape: string;
  xi: LineupPlayer[];
  changes: Array<{ out: LineupPlayer; reason: string; in: LineupPlayer | null; why: string }>;
  risks: LineupPlayer[];
  pushing: LineupPlayer[];
  /** The side's best FPL picks for this match, by the Scout's expected points. */
  picks?: Array<{ id: number; name: string; code: number; position: Position; xp: number }>;
}

/** The model's odds for one match, from each side's expected goals. */
export interface MatchOdds {
  homeGoals: number;
  awayGoals: number;
  homeWin: number;
  draw: number;
  awayWin: number;
  homeCleanSheet: number;
  awayCleanSheet: number;
  btts: number;
  scores: Array<{ home: number; away: number; p: number }>;
}

export interface Lineups {
  generated_at: string;
  gameweek: number | null;
  evidence: {
    seasons?: string[];
    xi?: number;
    xiLastMatch?: number;
    deputy?: number;
    fallback?: number;
    cases?: number;
    odds?: {
      matches: number;
      brier: number;
      brierBaseline: number;
      skill: number;
      cleanSheetPredicted: number;
      cleanSheetObserved: number;
    };
  };
  fixtures: Array<{
    id: number;
    kickoff: string | null;
    home: LineupSide;
    away: LineupSide;
    odds: MatchOdds | null;
  }>;
}

/** One match in a club's recent record. */
export interface FormMatch {
  round: number;
  opponent: string;
  isHome: boolean;
  xg: number;
  xgc: number;
  goals: number;
  conceded: number;
}

export interface ClubForm {
  recent: FormMatch[];
  season: {
    played: number;
    xg: number;
    xgc: number;
    goals: number;
    conceded: number;
    cleanSheets: number;
    /** 1 = created the most per match. */
    rankXg: number;
    /** 1 = allowed the fewest per match. */
    rankXgc: number;
  };
  window: { matches: number; xg: number; xgc: number };
}

export interface TeamForm {
  generated_at: string;
  /** Keyed by club short name. */
  teams: Record<string, ClubForm>;
}

/** One player's one match this season, as the pipeline exports it. */
export interface PlayerGameweek {
  player_id: number;
  fixture_id: number;
  round: number;
  /** Opponent's team id (not short name). */
  opponent_team: number;
  was_home: number;
  kickoff_time: string;
  minutes: number;
  total_points: number;
  starts: number;
  goals_scored: number;
  assists: number;
  clean_sheets: number;
  goals_conceded: number;
  bonus: number;
  bps: number;
  expected_goals: number;
  expected_assists: number;
  expected_goals_conceded: number;
  defensive_contribution: number;
  saves: number;
  yellow_cards: number;
  red_cards: number;
}

/** Daily price (£m) and ownership (%) per player, aligned with `days`. */
export interface PriceHistory {
  days: string[];
  players: Record<string, { price: Array<number | null>; own: Array<number | null> }>;
}

/** One player's attacking returns against the chances behind them. */
export interface PlayerLuck {
  minutes: number;
  goals: number;
  xg: number;
  assists: number;
  xa: number;
  xaFpl: number;
  points: number;
  xPoints: number;
  gap: number;
  p: number;
}

/** Where a track-record week's picks came from: frozen before the deadline, or replayed since. */
export type RecordSource = "frozen" | "replay";

export interface ScoutRecordWeek {
  round: number;
  source: RecordSource;
  /** Mean points the shortlist scored. */
  scout: number;
  /** Mean points it expected to. */
  scoutXp: number;
  /** Mean points of the top scorers so far, and of last season's; null with nothing to rank. */
  pointsSoFar: number | null;
  lastSeason: number | null;
  league: number;
  rho: number;
}

export interface CaptainRecordWeek extends CaptainWeek {
  source: RecordSource;
}

export interface PriceRecordSide {
  moves: number;
  caught: number;
  caught_by_pressure: number;
  bands: Array<{ from: number; to: number; called: number; observed: number }>;
}

export interface TrackRecord {
  generated_at: string;
  shortlist: number;
  summary: {
    weeks: number;
    frozenWeeks: number;
    scout?: number;
    scoutXp?: number;
    pointsSoFar?: number | null;
    lastSeason?: number | null;
    league?: number;
    rho?: number;
    captainPoints?: number;
    crowdPoints?: number;
    captainBeatCrowd?: number;
    captainLostToCrowd?: number;
  };
  scout: ScoutRecordWeek[];
  captain: CaptainRecordWeek[];
  minutes: {
    rows: number;
    brier: number;
    brierNaive: number;
    calibration: Array<{ predicted: number; observed: number; n: number }>;
  } | null;
  price: { nights: number; top: number; rise: PriceRecordSide; fall: PriceRecordSide } | null;
}
