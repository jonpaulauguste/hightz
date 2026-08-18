/**
 * Squad rules and validation for the planner.
 *
 * These are FPL's actual constraints, kept in one place so the pitch, the
 * picker and the validation banner cannot disagree about what is legal.
 */

import type { Player, Position } from "./types";

export const BUDGET = 100.0;
export const MAX_PER_CLUB = 3;

/** Squad composition: 2 GKP, 5 DEF, 5 MID, 3 FWD — fifteen players. */
export const SQUAD_SHAPE: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };

export interface Slot {
  id: string;
  position: Position;
  starter: boolean;
}

/**
 * Fixed 1-4-4-2 on the pitch with a four-man bench.
 *
 * Fixing the formation at the slot level is what keeps this simple: the eleven
 * starters and four substitutes together add up to exactly FPL's 2/5/5/3, so
 * composition can never drift out of legality no matter what the user picks.
 */
export const SLOTS: Slot[] = [
  { id: "gk1", position: "GKP", starter: true },
  ...["def1", "def2", "def3", "def4"].map((id) => ({ id, position: "DEF" as Position, starter: true })),
  ...["mid1", "mid2", "mid3", "mid4"].map((id) => ({ id, position: "MID" as Position, starter: true })),
  ...["fwd1", "fwd2"].map((id) => ({ id, position: "FWD" as Position, starter: true })),
  { id: "gk2", position: "GKP", starter: false },
  { id: "def5", position: "DEF", starter: false },
  { id: "mid5", position: "MID", starter: false },
  { id: "fwd3", position: "FWD", starter: false },
];

/** slot id -> player id. A missing key is an empty slot. */
export type Squad = Record<string, number | undefined>;

export interface SquadState {
  players: (Player | undefined)[];
  filled: number;
  cost: number;
  bank: number;
  clubCounts: Map<string, number>;
  overBudget: boolean;
  clubBreaches: string[];
  complete: boolean;
}

export function readSquad(squad: Squad, byId: Map<number, Player>): SquadState {
  const players = SLOTS.map((slot) => {
    const id = squad[slot.id];
    return id === undefined ? undefined : byId.get(id);
  });

  const picked = players.filter((p): p is Player => p !== undefined);
  const cost = picked.reduce((sum, p) => sum + p.price, 0);

  const clubCounts = new Map<string, number>();
  for (const player of picked) {
    clubCounts.set(player.team, (clubCounts.get(player.team) ?? 0) + 1);
  }

  const clubBreaches = [...clubCounts]
    .filter(([, count]) => count > MAX_PER_CLUB)
    .map(([team]) => team);

  return {
    players,
    filled: picked.length,
    cost: Math.round(cost * 10) / 10,
    bank: Math.round((BUDGET - cost) * 10) / 10,
    clubCounts,
    overBudget: cost > BUDGET + 1e-9,
    clubBreaches,
    complete: picked.length === SLOTS.length,
  };
}

/**
 * Why a given player cannot go into a given slot, or null if they can.
 *
 * Returning the reason rather than a boolean lets the picker grey a player out
 * *and* say why, which is far less frustrating than a row that silently
 * refuses to respond to a click.
 */
export function rejectionReason(
  player: Player,
  slot: Slot,
  squad: Squad,
  byId: Map<number, Player>,
): string | null {
  if (player.position !== slot.position) {
    return `${player.web_name} is a ${player.position}`;
  }

  const alreadyIn = Object.entries(squad).some(
    ([slotId, id]) => id === player.id && slotId !== slot.id,
  );
  if (alreadyIn) return "Already in your squad";

  const state = readSquad({ ...squad, [slot.id]: undefined }, byId);

  if (state.cost + player.price > BUDGET + 1e-9) {
    const spare = Math.round((BUDGET - state.cost) * 10) / 10;
    return `£${player.price.toFixed(1)}m — you have £${spare.toFixed(1)}m`;
  }

  if ((state.clubCounts.get(player.team) ?? 0) >= MAX_PER_CLUB) {
    return `Already have ${MAX_PER_CLUB} from ${player.team}`;
  }

  return null;
}

/**
 * Projected points for the squad in one gameweek.
 *
 * Only starters count, and the captain's score is doubled — matching how FPL
 * actually scores, so the number means something rather than being a sum of
 * everything you own.
 */
export function projectedPoints(
  squad: Squad,
  byId: Map<number, Player>,
  gameweekIndex: number,
  captainId: number | null,
): number {
  let total = 0;

  for (const slot of SLOTS) {
    if (!slot.starter) continue;
    const id = squad[slot.id];
    if (id === undefined) continue;

    const player = byId.get(id);
    const points = player?.proj?.[gameweekIndex] ?? 0;
    total += id === captainId ? points * 2 : points;
  }

  return Math.round(total * 10) / 10;
}
