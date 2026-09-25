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
): Exposure[] {
  const mine = new Map(picks.map((pick) => [pick.element, pick.multiplier * 100]));
  const ids = new Set([...mine.keys(), ...band.players.map((p) => p.id)]);
  const eo = new Map(band.players.map((p) => [p.id, p.eo]));

  return [...ids].map((id) => {
    const own = mine.get(id) ?? 0;
    const theirs = eo.get(id) ?? 0;
    return { id, mine: own, owned: mine.has(id), eo: theirs, net: Math.round((own - theirs) * 10) / 10 };
  });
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
