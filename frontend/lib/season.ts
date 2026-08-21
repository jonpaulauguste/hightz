/**
 * Swapping last week's static numbers for this afternoon's.
 *
 * The static export is rebuilt on a schedule, so between runs it is behind.
 * That is fine for prices and fixtures lists and completely wrong for a
 * leaderboard during a gameweek: an hour after Arsenal win 3-0, the goals
 * board should have Arsenal's scorers on it.
 *
 * The subtle part is not the players who *have* played. It is the 570 who have
 * not. Season totals reset every August, and a static export built before the
 * season started still holds last season's — so merging live numbers over the
 * top would leave everyone untouched by this gameweek showing last May's
 * tallies, next to three players showing today's. Every accumulating stat is
 * therefore reset to zero first, and only then patched.
 */

import type { Player } from "./types";

/**
 * Stats that accumulate over a season and reset when it starts.
 *
 * Price and ownership are deliberately absent: they describe the player right
 * now rather than what they have piled up, and zeroing them would be wrong.
 */
export const SEASON_STATS = [
  "minutes",
  "starts",
  "total_points",
  "goals_scored",
  "assists",
  "clean_sheets",
  "goals_conceded",
  "saves",
  "bonus",
  "bps",
  "expected_goals",
  "expected_assists",
  "expected_goal_involvements",
  "defensive_contribution",
] as const;

export type SeasonStat = (typeof SEASON_STATS)[number];

/** One player's season totals as the live endpoint reports them. */
export type SeasonTotals = Partial<Record<SeasonStat, number>>;

export interface NowPayload {
  updatedAt: string;
  /** The gameweek in progress, or the most recent one. */
  currentEvent: number | null;
  currentEventFinished: boolean;
  /** Fixtures in that gameweek, with scores as they stand. */
  fixtures: Array<{
    id: number;
    started: boolean;
    finished: boolean;
    minutes: number;
    scoreH: number | null;
    scoreA: number | null;
  }>;
  /** Element id to totals. Anyone absent has not featured this season. */
  players: Record<string, SeasonTotals>;
}

const ZEROED = Object.fromEntries(SEASON_STATS.map((stat) => [stat, 0])) as Record<
  SeasonStat,
  number
>;

/**
 * Apply live season totals over the static player list.
 *
 * @param players The static export.
 * @param totals Live totals by element id. Pass null to leave the export alone.
 * @returns A new array; the input is not modified.
 */
export function applySeasonTotals(
  players: Player[],
  totals: Record<string, SeasonTotals> | null,
): Player[] {
  if (!totals) return players;

  return players.map((player) => ({
    ...player,
    ...ZEROED,
    ...totals[String(player.id)],
  }));
}
