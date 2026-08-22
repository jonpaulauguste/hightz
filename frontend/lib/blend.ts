/**
 * Weighing this season against last, instead of picking one.
 *
 * **The problem, concretely.** Season totals reset in August. On the first
 * refresh of a new season every player in the export is on zero, and every
 * page that needs a season of evidence — the percentile radar, the scatter
 * plot, any per-90 rate — is handed nothing. Three pages went blank overnight
 * for exactly this reason.
 *
 * The fix is not to fall back to last season either, because by October that
 * would be ignoring what has actually happened. It is to weigh the two by how
 * much of this season there is: after one match a rate is one match's noise,
 * after twenty it is a description of the player, and the weight should move
 * between those smoothly rather than flipping at a cut-off somebody picked.
 *
 * So Haaland does not drop below an Ipswich striker on the strength of one
 * quiet afternoon — ninety minutes is worth about 15% against a season we
 * already watched — and by Christmas his own numbers are the ones being used.
 *
 * This mirrors `shrink()` in src/models/scout.py deliberately: the projection
 * and the charts should not disagree about what a player's rate is.
 */

import type { Player } from "./types";

/**
 * Minutes at which this season and last carry equal weight.
 *
 * 500 is about six full matches — roughly where a per-90 rate stops swinging
 * wildly on a single afternoon.
 */
export const BLEND_MINUTES = 500;

const MINUTES_IN_MATCH = 90;

/**
 * Blend a season-to-date total with last season's, as a per-90 rate.
 *
 * @param current This season's total.
 * @param minutes Minutes played this season.
 * @param last Last season's total.
 * @param lastMinutes Minutes played last season.
 * @returns A per-90 rate weighted toward whichever season we know more about.
 */
export function blendedRate(
  current: number,
  minutes: number,
  last: number,
  lastMinutes: number,
): number {
  const now = minutes > 0 ? (current / minutes) * MINUTES_IN_MATCH : null;
  const before = lastMinutes > 0 ? (last / lastMinutes) * MINUTES_IN_MATCH : null;

  if (now === null) return before ?? 0;
  if (before === null) return now;

  const weight = minutes / (minutes + BLEND_MINUTES);
  return weight * now + (1 - weight) * before;
}

/**
 * How much evidence there is about a player, in minutes.
 *
 * Both seasons count, which is what stops a chart emptying out every August.
 * Last season is discounted, because it is a year old and squads change.
 */
export function evidenceMinutes(player: Player): number {
  return (player.minutes ?? 0) + (player.last_minutes ?? 0) * 0.75;
}

/** Whether this season alone is enough to describe a player. */
export function hasCurrentSeasonSample(player: Player, threshold: number): boolean {
  return (player.minutes ?? 0) >= threshold;
}

/**
 * How much of a blended figure is coming from this season, 0 to 1.
 *
 * Surfaced so a page can say "mostly last season" rather than presenting a
 * blend as though it were observed.
 */
export function currentSeasonWeight(player: Player): number {
  const minutes = player.minutes ?? 0;
  if (minutes === 0) return 0;
  if ((player.last_minutes ?? 0) === 0) return 1;
  return minutes / (minutes + BLEND_MINUTES);
}
