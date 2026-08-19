/** Shapes of the JSON exports produced by scripts/export_data.py. */

export type Position = "GKP" | "DEF" | "MID" | "FWD";

export interface Player {
  id: number;
  /** Premier League asset code — drives the photo URL. Not the same as `id`. */
  code: number;
  /** Club asset code — drives the badge URL. Not the same as the team's `id`. */
  team_code: number;
  web_name: string;
  full_name: string;
  position: Position;
  team: string;
  price: number;
  total_points: number;
  minutes: number;
  starts: number;
  form: number;
  points_per_game: number;
  selected_by_percent: number;
  status: string;
  news: string | null;
  chance_of_playing_next_round: number | null;
  expected_goals: number;
  expected_assists: number;
  expected_goal_involvements: number;
  expected_goals_per_90: number;
  expected_assists_per_90: number;
  defensive_contribution: number;
  ict_index: number;
  /**
   * Naive projected points for the next five gameweeks, one entry each.
   * Arithmetic, not a model — see add_projection() in scripts/export_data.py.
   */
  proj: number[];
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
