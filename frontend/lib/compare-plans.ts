/**
 * Two versions of a plan, side by side.
 *
 * The question this answers is "which way is better?": the same team with a
 * chip played in one week or the next. Most of the fifteen is the same either
 * way, so only what differs is reported, week by week, with totals over
 * whichever gameweeks are being judged.
 */

import { freeTransfersAfter, type ChipName, type WeekState } from "./plan";
import { allIds } from "./squad";

export type Version = "A" | "B";

/** A player who is not doing the same job in both versions that week. */
export interface Difference {
  id: number;
  starts: boolean;
}

export interface WeekComparison {
  gameweek: number;
  a: WeekState;
  b: WeekState;
  /** Who A has that B lacks, or plays differently: starters first. And the reverse. */
  onlyA: Difference[];
  onlyB: Difference[];
  /** Same eleven, substitutes, captain and chip, and the same points docked. */
  same: boolean;
}

/** Players in `mine` who are missing from `theirs`, or start in one and sit on the bench in the other. */
function differences(mine: WeekState, theirs: WeekState): Difference[] {
  const owned = new Set(allIds(theirs.squad));
  const theirStarters = new Set(theirs.squad.starters);
  const starters = new Set(mine.squad.starters);
  return allIds(mine.squad)
    .map((id) => ({ id, starts: starters.has(id) }))
    .filter(({ id, starts }) => !owned.has(id) || theirStarters.has(id) !== starts)
    .sort((x, y) => Number(y.starts) - Number(x.starts));
}

export function comparePlans(a: WeekState[], b: WeekState[]): WeekComparison[] {
  return a.map((week, i) => {
    const other = b[i];
    const onlyA = differences(week, other);
    const onlyB = differences(other, week);
    return {
      gameweek: week.gameweek,
      a: week,
      b: other,
      onlyA,
      onlyB,
      same:
        onlyA.length === 0 &&
        onlyB.length === 0 &&
        week.squad.captain === other.squad.captain &&
        week.chip === other.chip &&
        week.hitPoints === other.hitPoints,
    };
  });
}

export interface RunTotals {
  /** Projected points, after hits. */
  xp: number;
  hits: number;
  /** £m in the bank once the run is over. */
  bank: number;
  /** Free transfers for the gameweek after the run. */
  freeTransfers: number;
}

/**
 * What a version adds up to over the gameweeks `from` to `to`, both included.
 *
 * @param startBank The bank before the plan's first gameweek. A Free Hit's
 *   bank reverts with its squad, so a run ending on one looks back past it.
 */
export function runTotals(states: WeekState[], from: number, to: number, startBank: number): RunTotals {
  const run = states.slice(from, to + 1);
  const last = states[to];
  const kept = states.slice(0, to + 1).findLast((s) => s.chip !== "freehit");
  return {
    xp: Math.round(run.reduce((sum, s) => sum + s.xp, 0) * 10) / 10,
    hits: run.reduce((sum, s) => sum + s.hitPoints, 0),
    bank: kept?.bank ?? startBank,
    freeTransfers: freeTransfersAfter(last.freeTransfers, last.made, last.chip),
  };
}

/** The chips a version plays, in order: how the reader tells the two apart. */
export function chipsPlanned(states: WeekState[]): Array<{ chip: ChipName; gameweek: number }> {
  return states.flatMap((s) => (s.chip ? [{ chip: s.chip, gameweek: s.gameweek }] : []));
}
