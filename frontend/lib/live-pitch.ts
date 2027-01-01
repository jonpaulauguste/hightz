/**
 * How one manager's live gameweek is laid out on the My Team pitch.
 *
 * Pure: takes the rows the live route sends and says who starts, where they
 * stand, and what figure and armband each card carries.
 */

import type { FixtureState, PointsLine } from "./live";
import type { Position } from "./types";

/** One pick as /api/entry/{id}/live/{gw} sends it. */
export interface LivePickRow {
  element: number;
  /** FPL's slot, 1 to 15. */
  position: number;
  multiplier: number;
  isCaptain: boolean;
  isViceCaptain: boolean;
  minutes: number;
  /** Includes any provisional bonus; before the captain's multiplier. */
  points: number;
  provisionalBonus: number;
  bps: number;
  breakdown: PointsLine[];
  state: FixtureState;
}

const LINES: Position[] = ["GKP", "DEF", "MID", "FWD"];

/**
 * Split a squad into the eleven and the bench.
 *
 * Inputs: the fifteen picks, with multipliers after any auto-subs, and the
 * chip played. With Bench Boost everyone scores, so the bench is where the
 * manager put it; otherwise it is whoever will not count. Both keep the
 * order they came in.
 */
export function splitSquad<T extends { position: number; multiplier: number }>(
  rows: T[],
  chip: string | null,
): { starters: T[]; bench: T[] } {
  const starts = (row: T) => (chip === "bboost" ? row.position <= 11 : row.multiplier > 0);
  return { starters: rows.filter(starts), bench: rows.filter((row) => !starts(row)) };
}

/**
 * The eleven as lines, keeper first.
 *
 * Inputs: the starters and a way to ask a player's position. Output: one list
 * per line that has anyone in it. A player with no known position gets a line
 * of his own at the end, so he is never silently missing.
 */
export function pitchLines<T extends { element: number }>(
  starters: T[],
  positionOf: (element: number) => Position | undefined,
): T[][] {
  const lines = LINES.map((line) => starters.filter((row) => positionOf(row.element) === line));
  lines.push(starters.filter((row) => positionOf(row.element) === undefined));
  return lines.filter((line) => line.length > 0);
}

/**
 * The figure on a card.
 *
 * Inputs: a row's points, multiplier, minutes and match state. Output: his
 * points as they count (a benched player's own), or null while there is
 * nothing to report because he has not played and still might.
 */
export function cardScore(row: {
  points: number;
  multiplier: number;
  minutes: number;
  state: FixtureState;
}): number | null {
  if (row.state !== "finished" && row.minutes === 0 && row.points === 0) return null;
  return row.points * Math.max(row.multiplier, 1);
}

/** The disc on a card: captain, vice-captain, or triple captain. */
export function armband(row: {
  isCaptain: boolean;
  isViceCaptain: boolean;
  multiplier: number;
}): "C" | "V" | "3" | undefined {
  if (row.isCaptain) return row.multiplier === 3 ? "3" : "C";
  return row.isViceCaptain ? "V" : undefined;
}
