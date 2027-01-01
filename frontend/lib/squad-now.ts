/**
 * Your squad as it stands right now: current prices, and the money left after
 * any moves you have planned for the next deadline.
 */

import { type Paid, type Plan, resolve } from "./plan";
import { allIds } from "./squad";
import type { Player } from "./types";

/**
 * Players at their current price, which can be ahead of the price they were
 * built with.
 *
 * @param rows Live prices in tenths of £m, as /api/prices sends them.
 * @returns The same list when there is nothing to change.
 */
export function withLivePrices<T extends { id: number; price: number }>(
  players: T[],
  rows: Array<{ id: number; cost: number }>,
): T[] {
  if (rows.length === 0) return players;
  const costs = new Map(rows.map((row) => [row.id, row.cost / 10]));
  return players.map((player) => {
    const price = costs.get(player.id);
    return price === undefined || price === player.price ? player : { ...player, price };
  });
}

export interface SquadMoney {
  /** £m: the fifteen at current prices plus the bank, as FPL counts it. */
  value: number;
  bank: number;
  /** Transfers planned for the gameweek and counted in the figures. */
  planned: number;
}

/**
 * @param gameweek The next one to be played. A Free Hit planned for it is left
 *   out: that squad is borrowed, not owned.
 * @returns Null unless all fifteen can be priced.
 */
export function squadMoney(plan: Plan, gameweek: number, byId: Map<number, Player>): SquadMoney | null {
  const borrowed = plan.weeks[String(gameweek)]?.chip === "freehit";
  const [state] = resolve(borrowed ? { ...plan, weeks: {} } : plan, [gameweek], byId);
  const owned = allIds(state.squad).flatMap((id) => byId.get(id) ?? []);
  if (owned.length !== 15) return null;

  const cost = owned.reduce((sum, player) => sum + player.price, 0);
  return { value: Math.round((cost + state.bank) * 10) / 10, bank: state.bank, planned: state.made };
}

/**
 * The bank and purchase prices once every move planned up to `gameweek` has
 * been made.
 */
export function plannedMoney(plan: Plan, gameweek: number, byId: Map<number, Player>): { bank: number; paid: Paid } {
  const earlier = Object.keys(plan.weeks).map(Number).filter((gw) => gw < gameweek);
  const states = resolve(plan, [...earlier.sort((a, b) => a - b), gameweek], byId);
  const { bank, paid } = states[states.length - 1];
  return { bank, paid };
}
