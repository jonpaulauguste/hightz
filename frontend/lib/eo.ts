/**
 * Effective ownership: which band a manager belongs to, how sure the sample
 * is, and where a team's exposure differs from the managers around it.
 */

import { LEGAL_FORMATIONS } from "./squad";
import type { EoBand, Position } from "./types";

/** The band containing a rank, or the lowest band for anyone off the end. */
export function bandForRank(rank: number, bands: EoBand[]): EoBand | undefined {
  return bands.find((band) => band.first <= rank && rank <= band.last) ?? bands[bands.length - 1];
}

/**
 * The 95% margin of error on an ownership share, in percentage points, at its
 * widest (a 50% share). A sample of 1,000 gives about ±3.1.
 */
export function marginOfError(sampled: number): number {
  if (sampled <= 0) return Infinity;
  return 1.96 * Math.sqrt(0.25 / sampled) * 100;
}

export interface Exposure {
  id: number;
  /** Your multiplier as a percentage: 0 benched or unowned, 100 starting, 200 captain. */
  mine: number;
  /** In your fifteen at all. Tells a benched player apart from one you do not own. */
  owned: boolean;
  eo: number;
  /** Positive: his points gain you ground on this band. Negative: they cost you. */
  net: number;
}

/**
 * How each player's points move you against a band.
 *
 * Every point a player scores is worth `mine - eo` percent of a point to you
 * relative to the average manager in the band: a 150% EO player you do not
 * own costs you 1.5 points for every point he scores.
 */
export function exposure(
  picks: Array<{ element: number; multiplier: number }>,
  band: EoBand,
  { projected = false }: { projected?: boolean } = {},
): Exposure[] {
  const mine = new Map(picks.map((pick) => [pick.element, pick.multiplier * 100]));
  const ids = new Set([...mine.keys(), ...band.players.map((p) => p.id)]);
  const eo = new Map(band.players.map((p) => [p.id, projected ? (p.projected ?? p.eo) : p.eo]));

  return [...ids].map((id) => {
    const own = mine.get(id) ?? 0;
    const theirs = eo.get(id) ?? 0;
    return { id, mine: own, owned: mine.has(id), eo: theirs, net: Math.round((own - theirs) * 10) / 10 };
  });
}

/** A player's chance of playing next, as a percentage: unflagged is 100. */
export function chanceNow(status: string, chance: number | null): number {
  return status === "a" ? 100 : (chance ?? 0);
}

/** A flag at or above this still counts as fit: owners start 75% players. */
const FIT = 75;

/**
 * Next gameweek's effective ownership in a band, from this one's choices and
 * today's injury news.
 *
 * Starts from what managers *chose* for the sampled gameweek (before any
 * automatic subs), then adjusts only for what has changed since:
 *
 * - **Less likely to play than at the deadline:** his owners start him in
 *   proportion. A player who was fit and is now ruled out keeps no starts.
 * - **Back from a knock** (flagged under 75% then, fitter now): his owners
 *   could not show how often they start him fit, so he gets the rate at which
 *   owners start similarly popular players at his position, scaled by his
 *   chance of playing now. Never fewer starts than he actually had.
 * - Otherwise, the choices stand.
 *
 * Captaincy moves with the starts when a player gets less fit; a player back
 * from injury keeps the captaincy he had, which will undercount a returning
 * star. Transfers made since the deadline are not in the sample, so ownership
 * itself is last week's.
 *
 * @param band One rank band from eo.json.
 * @param chances Player id to chance of playing now (chanceNow).
 * @param positions Player id to position.
 * @returns The band with `projected` and `projectedStarting` on every player.
 */
export function projectBand(
  band: EoBand,
  chances: Map<number, number>,
  positions: Map<number, Position>,
): EoBand {
  const chosen = (p: EoBand["players"][number]) => p.selected ?? p.starting;
  const fit = band.players.filter((p) => (p.chanceAtDeadline ?? 100) >= FIT && (chances.get(p.id) ?? 100) >= FIT);

  // Of all the owners of comparable fit players, the share who started them.
  const startRate = (player: EoBand["players"][number]): number => {
    const position = positions.get(player.id);
    const samePosition = fit.filter((p) => positions.get(p.id) === position && p.owned > 0);
    const similar = samePosition.filter((p) => p.owned >= player.owned / 2 && p.owned <= player.owned * 2);
    const pool = similar.length > 0 ? similar : samePosition;
    const owned = pool.reduce((sum, p) => sum + p.owned, 0);
    return owned > 0 ? pool.reduce((sum, p) => sum + chosen(p), 0) / owned : 0;
  };

  const round1 = (value: number) => Math.round(value * 10) / 10;

  return {
    ...band,
    players: band.players.map((player) => {
      const starts = chosen(player);
      const armband = Math.max((player.intended ?? player.eo) - starts, 0);
      const then = player.chanceAtDeadline ?? 100;
      const now = chances.get(player.id) ?? 100;

      let nextStarts = starts;
      let nextArmband = armband;
      if (now < then) {
        const keep = then > 0 ? now / then : 0;
        nextStarts = starts * keep;
        nextArmband = armband * keep;
      } else if (then < FIT && now > then) {
        nextStarts = Math.max(starts, player.owned * startRate(player) * (now / 100));
      }

      return { ...player, projected: round1(nextStarts + nextArmband), projectedStarting: round1(nextStarts) };
    }),
  };
}

/** The biggest threats (most negative net) and differentials (most positive). */
export function extremes(rows: Exposure[], limit: number): { threats: Exposure[]; differentials: Exposure[] } {
  return {
    threats: rows.filter((r) => r.net < 0).sort((a, b) => a.net - b.net).slice(0, limit),
    differentials: rows.filter((r) => r.net > 0).sort((a, b) => b.net - a.net).slice(0, limit),
  };
}

/**
 * The template's eleven: the most-started players in the template squad that
 * fit a legal formation, the way an elite manager's own eleven is picked.
 *
 * @returns starters and bench, each as player ids.
 */
export function templateXI(
  squad: number[],
  positions: Map<number, Position>,
  starting: Map<number, number>,
): { starters: number[]; bench: number[] } {
  const byPosition: Record<Position, number[]> = { GKP: [], DEF: [], MID: [], FWD: [] };
  for (const id of squad) {
    const position = positions.get(id);
    if (position) byPosition[position].push(id);
  }
  const score = (id: number) => starting.get(id) ?? 0;
  for (const ids of Object.values(byPosition)) ids.sort((a, b) => score(b) - score(a));

  let best: number[] = [];
  let top = -1;
  for (const shape of LEGAL_FORMATIONS) {
    if ((Object.keys(shape) as Position[]).some((p) => byPosition[p].length < shape[p])) continue;
    const ids = (Object.keys(shape) as Position[]).flatMap((p) => byPosition[p].slice(0, shape[p]));
    const total = ids.reduce((sum, id) => sum + score(id), 0);
    if (total > top) {
      top = total;
      best = ids;
    }
  }
  const chosen = new Set(best);
  return { starters: best, bench: squad.filter((id) => !chosen.has(id)) };
}
