/**
 * Squad rules, formations and substitutions.
 *
 * These are FPL's actual constraints, kept in one place so the pitch, the
 * picker and the validation banner cannot disagree about what is legal.
 *
 * The important modelling decision: **formation is derived, not chosen.** FPL
 * does not ask you to pick 4-4-2 and then fill it — you own fifteen players,
 * start eleven, and whatever shape that produces is your formation, provided
 * it is legal. Modelling it the other way round (fixed slots per position)
 * makes 3-5-2 and 3-4-3 unreachable, so `starters` is the source of truth and
 * the shape falls out of it.
 */

import type { Player, Position } from "./types";

export const BUDGET = 100.0;
export const MAX_PER_CLUB = 3;
export const STARTING_XI = 11;

export const POSITIONS: Position[] = ["GKP", "DEF", "MID", "FWD"];

/** Squad composition: 2 GKP, 5 DEF, 5 MID, 3 FWD — fifteen players. */
export const SQUAD_SHAPE: Record<Position, number> = { GKP: 2, DEF: 5, MID: 5, FWD: 3 };

/**
 * Legal counts in a starting eleven, per position.
 *
 * Exactly one keeper; at least three defenders and one forward, because you
 * cannot field a back line or an attack of nobody. Everything between is
 * allowed, which is what makes 3-4-3, 3-5-2, 4-4-2, 5-3-2 and 5-4-1 all valid.
 */
export const FORMATION_LIMITS: Record<Position, { min: number; max: number }> = {
  GKP: { min: 1, max: 1 },
  DEF: { min: 3, max: 5 },
  MID: { min: 2, max: 5 },
  FWD: { min: 1, max: 3 },
};

/** Player ids by position, at fixed lengths. `undefined` is an empty slot. */
export type Picks = Record<Position, (number | undefined)[]>;

export interface Squad {
  picks: Picks;
  /** Ids of the eleven who start. Order is not meaningful. */
  starters: number[];
  captain: number | null;
  /** Vice-captain: scores double if the captain does not play. */
  vice?: number | null;
  /** The three outfield substitutes, first sub first. The keeper is always on the end. */
  bench?: number[];
}

export function emptySquad(): Squad {
  return {
    picks: {
      GKP: Array<number | undefined>(SQUAD_SHAPE.GKP).fill(undefined),
      DEF: Array<number | undefined>(SQUAD_SHAPE.DEF).fill(undefined),
      MID: Array<number | undefined>(SQUAD_SHAPE.MID).fill(undefined),
      FWD: Array<number | undefined>(SQUAD_SHAPE.FWD).fill(undefined),
    },
    starters: [],
    captain: null,
  };
}

/**
 * Repair a squad loaded from storage.
 *
 * A saved squad can outlive the shape that produced it — an older release, a
 * hand-edited localStorage entry, a player who has left the league. Rather
 * than trusting it, everything is re-derived: unknown ids dropped, arrays
 * resized, starters filtered to players actually owned, captain cleared if
 * they are no longer starting.
 */
export function normalise(raw: unknown, byId: Map<number, Player>): Squad {
  const squad = emptySquad();
  if (typeof raw !== "object" || raw === null) return squad;

  const input = raw as Partial<Squad>;

  for (const position of POSITIONS) {
    const saved = input.picks?.[position];
    if (!Array.isArray(saved)) continue;

    for (let i = 0; i < SQUAD_SHAPE[position]; i++) {
      const id = saved[i];
      const player = typeof id === "number" ? byId.get(id) : undefined;
      // Guard against a player who has changed position between seasons.
      if (player && player.position === position) squad.picks[position][i] = id;
    }
  }

  const owned = new Set(allIds(squad));
  squad.starters = (input.starters ?? []).filter((id) => owned.has(id)).slice(0, STARTING_XI);

  const captain = input.captain ?? null;
  squad.captain = captain !== null && squad.starters.includes(captain) ? captain : null;

  // Clamp rather than re-pick. An incomplete squad has an incomplete eleven by
  // definition, and re-deriving it here used to wipe every starter on the way
  // back out of storage — which meant a player you had just placed on the
  // pitch reappeared on the bench.
  return ensureLegalXI({ ...squad, starters: clampStarters(squad.starters, byId) }, byId);
}

/**
 * Trim a starter list to something a squad could legally grow into.
 *
 * Caps the total at eleven and each position at its maximum, but does not
 * require the minimums or a full eleven — those only apply to a finished team,
 * and applying them mid-build throws away work in progress.
 */
function clampStarters(starters: number[], byId: Map<number, Player>): number[] {
  const counts: Formation = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  const kept: number[] = [];

  for (const id of starters) {
    if (kept.length >= STARTING_XI) break;
    const player = byId.get(id);
    if (!player) continue;
    if (counts[player.position] >= FORMATION_LIMITS[player.position].max) continue;
    counts[player.position] += 1;
    kept.push(id);
  }

  return kept;
}

/**
 * Could this set of starters still become a legal eleven?
 *
 * Maxima and the eleven-player ceiling always apply. Minimums do not, because
 * a squad with three players picked has zero forwards and that is fine.
 */
function withinStarterLimits(starters: number[], byId: Map<number, Player>): boolean {
  if (starters.length > STARTING_XI) return false;

  const counts: Formation = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const id of starters) {
    const player = byId.get(id);
    if (player) counts[player.position] += 1;
  }

  return POSITIONS.every((p) => counts[p] <= FORMATION_LIMITS[p].max);
}

export function allIds(squad: Squad): number[] {
  return POSITIONS.flatMap((position) =>
    squad.picks[position].filter((id): id is number => id !== undefined),
  );
}

export function positionOf(squad: Squad, id: number): Position | null {
  for (const position of POSITIONS) {
    if (squad.picks[position].includes(id)) return position;
  }
  return null;
}

export type Formation = Record<Position, number>;

export function formationOf(squad: Squad, byId: Map<number, Player>): Formation {
  const counts: Formation = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const id of squad.starters) {
    const player = byId.get(id);
    if (player) counts[player.position] += 1;
  }
  return counts;
}

/** "4-4-2" — outfield only, the way football writes it. */
export function formationLabel(formation: Formation): string {
  return `${formation.DEF}-${formation.MID}-${formation.FWD}`;
}

export function isLegalFormation(formation: Formation): boolean {
  const total = POSITIONS.reduce((sum, p) => sum + formation[p], 0);
  if (total !== STARTING_XI) return false;

  return POSITIONS.every(
    (p) => formation[p] >= FORMATION_LIMITS[p].min && formation[p] <= FORMATION_LIMITS[p].max,
  );
}

/**
 * Would starting this exact set of players be legal?
 *
 * Used to decide whether a substitution is allowed before it happens, so the
 * UI can grey out an illegal swap rather than performing it and then
 * complaining.
 */
function isLegalStarterSet(starters: number[], byId: Map<number, Player>): boolean {
  const counts: Formation = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const id of starters) {
    const player = byId.get(id);
    if (player) counts[player.position] += 1;
  }
  return isLegalFormation(counts);
}

/**
 * Swap a starter and a substitute.
 *
 * Returns the new squad, or null if the swap would produce an illegal shape —
 * benching your only keeper, or dropping to two defenders.
 */
export function substitute(
  squad: Squad,
  outId: number,
  inId: number,
  byId: Map<number, Player>,
): Squad | null {
  const starting = squad.starters.includes(outId);
  const benched = !squad.starters.includes(inId);
  if (!starting || !benched) return null;

  const starters = squad.starters.filter((id) => id !== outId).concat(inId);

  /*
   * A finished eleven must stay fully legal — minimums included, so you cannot
   * bench your last forward. A part-built one only has to stay within the
   * maxima, because its minimums are not met yet and never could be. Without
   * this split, no substitution worked until the fifteenth player was picked.
   */
  const complete = squad.starters.length === STARTING_XI;
  const ok = complete
    ? isLegalStarterSet(starters, byId)
    : withinStarterLimits(starters, byId);
  if (!ok) return null;

  return {
    ...squad,
    starters,
    // A captain who has just been benched cannot stay captain.
    captain: squad.captain === outId ? null : squad.captain,
  };
}

/** Can these two players swap places, in either direction? */
export function canSubstitute(
  squad: Squad,
  a: number,
  b: number,
  byId: Map<number, Player>,
): boolean {
  return substitute(squad, a, b, byId) !== null || substitute(squad, b, a, byId) !== null;
}

/**
 * Every legal outfield shape: ten players across DEF, MID and FWD.
 *
 * Enumerated once rather than derived at call time — there are only eight, and
 * having them as data makes it obvious what "legal formation" actually means.
 * 3-4-3, 3-5-2, 4-3-3, 4-4-2, 4-5-1, 5-2-3, 5-3-2, 5-4-1.
 */
export const LEGAL_FORMATIONS: Formation[] = (() => {
  const shapes: Formation[] = [];

  for (let def = FORMATION_LIMITS.DEF.min; def <= FORMATION_LIMITS.DEF.max; def++) {
    for (let mid = FORMATION_LIMITS.MID.min; mid <= FORMATION_LIMITS.MID.max; mid++) {
      const fwd = STARTING_XI - 1 - def - mid;
      if (fwd < FORMATION_LIMITS.FWD.min || fwd > FORMATION_LIMITS.FWD.max) continue;
      shapes.push({ GKP: 1, DEF: def, MID: mid, FWD: fwd });
    }
  }

  return shapes;
})();

/**
 * Choose the highest-projecting legal eleven from the players available.
 *
 * Tries every legal shape and keeps the best. Existing starters are preferred
 * over bench players of equal projection, so a manual substitution is not
 * silently undone the next time the squad changes.
 *
 * Returns the current starters unchanged when they already form a legal XI —
 * this only ever repairs an invalid state, it does not second-guess the user.
 */
export function ensureLegalXI(
  squad: Squad,
  byId: Map<number, Player>,
  gameweekIndex = 0,
): Squad {
  const owned = new Set(allIds(squad));
  const starters = squad.starters.filter((id) => owned.has(id));

  if (isLegalStarterSet(starters, byId)) {
    return starters.length === squad.starters.length
      ? squad
      : { ...squad, starters, captain: starters.includes(squad.captain ?? -1) ? squad.captain : null };
  }

  const existing = new Set(starters);
  const byPosition: Record<Position, Player[]> = { GKP: [], DEF: [], MID: [], FWD: [] };

  for (const id of owned) {
    const player = byId.get(id);
    if (player) byPosition[player.position].push(player);
  }

  const score = (player: Player) => player.proj?.[gameweekIndex] ?? 0;

  for (const position of POSITIONS) {
    byPosition[position].sort((a, b) => {
      // Keep an existing starter ahead of an equally-projecting substitute.
      const bias = Number(existing.has(b.id)) - Number(existing.has(a.id));
      return bias !== 0 ? bias : score(b) - score(a);
    });
  }

  let best: { ids: number[]; total: number } | null = null;

  for (const shape of LEGAL_FORMATIONS) {
    const ids: number[] = [];
    let total = 0;
    let feasible = true;

    for (const position of POSITIONS) {
      const available = byPosition[position];
      if (available.length < shape[position]) {
        feasible = false;
        break;
      }
      for (const player of available.slice(0, shape[position])) {
        ids.push(player.id);
        total += score(player);
      }
    }

    if (feasible && (best === null || total > best.total)) best = { ids, total };
  }

  // Not enough players for any legal shape yet. Leave the squad exactly as it
  // is: a part-built eleven is the normal state while picking, and clearing it
  // would throw away every choice made so far.
  if (best === null) return squad;

  return {
    ...squad,
    starters: best.ids,
    captain: best.ids.includes(squad.captain ?? -1) ? squad.captain : null,
  };
}

/**
 * Add a player to a slot.
 *
 * `startOnPitch` comes from the tile that was clicked: filling a shirt on the
 * grass starts the player, filling a bench tile does not. That is more
 * predictable than inferring intent, and the layout already guarantees the
 * tile is legal for the current shape.
 */
export function withPlayer(
  squad: Squad,
  position: Position,
  index: number,
  player: Player,
  byId: Map<number, Player>,
  startOnPitch: boolean,
  gameweekIndex = 0,
): Squad {
  const picks: Picks = { ...squad.picks, [position]: [...squad.picks[position]] };
  const replaced = picks[position][index];
  picks[position][index] = player.id;

  // Drop the outgoing player, and the incoming one from wherever else they sat.
  const starters = squad.starters.filter((id) => id !== replaced && id !== player.id);
  const captain = squad.captain === replaced ? null : squad.captain;

  if (startOnPitch && starters.length < STARTING_XI) starters.push(player.id);

  // Once the fifteenth player lands, an eleven becomes reachable — fill it,
  // preserving whoever is already starting.
  return ensureLegalXI({ picks, starters, captain }, byId, gameweekIndex);
}

export function withoutPlayer(squad: Squad, position: Position, index: number): Squad {
  const picks: Picks = { ...squad.picks, [position]: [...squad.picks[position]] };
  const removed = picks[position][index];
  picks[position][index] = undefined;

  // Deliberately not re-picking the eleven here. Removing someone should leave
  // an empty shirt exactly where they were, not reshuffle the whole team.
  return {
    picks,
    starters: squad.starters.filter((id) => id !== removed),
    captain: squad.captain === removed ? null : squad.captain,
  };
}

/**
 * The shape an empty or half-built squad is laid out in.
 *
 * 4-4-2 purely because it is the most familiar; nothing depends on it. As soon
 * as eleven players are starting, the real formation takes over.
 */
export const DEFAULT_SHAPE: Formation = { GKP: 1, DEF: 4, MID: 4, FWD: 2 };

/**
 * The shape to lay the pitch out in right now.
 *
 * Once eleven are starting this is simply their formation. Before that, it is
 * the legal shape that accommodates whoever is already on the pitch with the
 * least slack — so adding players rearranges the layout as little as possible
 * rather than snapping back to a default on every click.
 */
export function currentShape(squad: Squad, byId: Map<number, Player>): Formation {
  const counts = formationOf(squad, byId);
  if (isLegalFormation(counts)) return counts;

  const fits = LEGAL_FORMATIONS.filter((shape) =>
    POSITIONS.every((position) => shape[position] >= counts[position]),
  );
  if (fits.length === 0) return DEFAULT_SHAPE;

  const slack = (shape: Formation) =>
    POSITIONS.reduce((sum, p) => sum + (shape[p] - counts[p]), 0);
  const distanceFromDefault = (shape: Formation) =>
    POSITIONS.reduce((sum, p) => sum + Math.abs(shape[p] - DEFAULT_SHAPE[p]), 0);

  return fits.sort(
    (a, b) => slack(a) - slack(b) || distanceFromDefault(a) - distanceFromDefault(b),
  )[0];
}

/** One tile on the pitch or bench: a squad slot, filled or empty. */
export interface Tile {
  position: Position;
  /** Index of this slot within its position group. */
  index: number;
  playerId?: number;
  onPitch: boolean;
}

/**
 * Arrange the fifteen squad slots into eleven pitch tiles and four bench tiles.
 *
 * This fixes a real bug: the pitch used to render only the slots that happened
 * to be filled plus one placeholder per row, so an empty squad showed three
 * boxes instead of fifteen and there was no way to build a full team.
 *
 * Every slot appears exactly once, and the counts are structural rather than
 * incidental: the shape puts N of each position on the pitch, and the squad
 * always holds 2/5/5/3, so the bench is always the remaining four — one keeper
 * and three outfield, whatever the formation.
 */
export function layout(
  squad: Squad,
  byId: Map<number, Player>,
): { pitch: Record<Position, Tile[]>; bench: Tile[] } {
  const shape = currentShape(squad, byId);
  const pitch = {} as Record<Position, Tile[]>;
  const bench: Tile[] = [];

  for (const position of POSITIONS) {
    const slots: Tile[] = squad.picks[position].map((playerId, index) => ({
      position,
      index,
      playerId,
      onPitch: false,
    }));

    const starting = slots.filter(
      (slot) => slot.playerId !== undefined && squad.starters.includes(slot.playerId),
    );
    // Mutable: the pitch may need to draw from here to fill its shape.
    const benched = slots.filter(
      (slot) => slot.playerId !== undefined && !squad.starters.includes(slot.playerId),
    );
    const empty = slots.filter((slot) => slot.playerId === undefined);

    /*
     * Starters take the pitch first, then empty slots, then — if the shape
     * still is not full — players currently benched.
     *
     * That last fallback matters. Without it, a position whose slots are all
     * filled but under-started could not be padded at all: the pitch came up
     * short and the surplus sat on the bench, producing ten starters and five
     * substitutes. The eleven and the four are structural, so the layout has
     * to honour them whatever state the squad is in.
     */
    const onPitch = [...starting];
    while (onPitch.length < shape[position] && empty.length > 0) {
      onPitch.push(empty.shift() as Tile);
    }
    while (onPitch.length < shape[position] && benched.length > 0) {
      onPitch.push(benched.shift() as Tile);
    }

    // Any starter beyond what the shape allows spills to the bench. Only
    // reachable from a squad loaded out of storage in an odd state.
    const spill = onPitch.splice(shape[position]);

    pitch[position] = onPitch.map((tile) => ({ ...tile, onPitch: true }));
    bench.push(...spill, ...benched, ...empty);
  }

  // The keeper first, then the outfield substitutes in the order they come on.
  const rank = (tile: Tile) => {
    if (tile.position === "GKP") return -1;
    const at = tile.playerId === undefined ? -1 : (squad.bench ?? []).indexOf(tile.playerId);
    return at === -1 ? Number.MAX_SAFE_INTEGER : at;
  };
  bench.sort((a, b) => rank(a) - rank(b));

  return { pitch, bench };
}

/**
 * Move a player into a specific slot, filled or empty.
 *
 * This is what dragging a shirt onto an empty space does. Only a slot of the
 * player's own position can take them, since squad slots are position-bound;
 * everything else is a substitution, handled above.
 */
export function moveToSlot(
  squad: Squad,
  playerId: number,
  position: Position,
  index: number,
  onPitch: boolean,
  byId: Map<number, Player>,
): Squad | null {
  const player = byId.get(playerId);
  if (!player || player.position !== position) return null;
  if (squad.picks[position][index] !== undefined) return null;

  const from = positionOf(squad, playerId);
  if (from === null) return null;

  const picks: Picks = {
    ...squad.picks,
    [position]: [...squad.picks[position]],
  };
  picks[position][picks[position].indexOf(playerId)] = undefined;
  picks[position][index] = playerId;

  const starters = squad.starters.filter((id) => id !== playerId);
  if (onPitch) starters.push(playerId);

  if (!withinStarterLimits(starters, byId)) return null;

  return {
    picks,
    starters,
    captain: starters.includes(squad.captain ?? -1) ? squad.captain : null,
  };
}

export interface SquadSummary {
  filled: number;
  cost: number;
  bank: number;
  clubCounts: Map<string, number>;
  overBudget: boolean;
  clubBreaches: string[];
  complete: boolean;
  formation: Formation;
  formationLabel: string;
  legalFormation: boolean;
}

export function summarise(squad: Squad, byId: Map<number, Player>): SquadSummary {
  const picked = allIds(squad)
    .map((id) => byId.get(id))
    .filter((p): p is Player => p !== undefined);

  const cost = picked.reduce((sum, p) => sum + p.price, 0);

  const clubCounts = new Map<string, number>();
  for (const player of picked) {
    clubCounts.set(player.team, (clubCounts.get(player.team) ?? 0) + 1);
  }

  const formation = formationOf(squad, byId);

  return {
    filled: picked.length,
    cost: Math.round(cost * 10) / 10,
    bank: Math.round((BUDGET - cost) * 10) / 10,
    clubCounts,
    overBudget: cost > BUDGET + 1e-9,
    clubBreaches: [...clubCounts].filter(([, n]) => n > MAX_PER_CLUB).map(([team]) => team),
    complete: picked.length === 15,
    formation,
    formationLabel: formationLabel(formation),
    legalFormation: isLegalFormation(formation),
  };
}

/**
 * The cheapest available player for each position.
 *
 * Read from the actual pool rather than hardcoded, because FPL's floor prices
 * move between seasons and a stale constant would silently mis-price the
 * reserve calculation below.
 */
export function cheapestByPosition(players: Iterable<Player>): Record<Position, number> {
  const cheapest: Record<Position, number> = {
    GKP: Infinity,
    DEF: Infinity,
    MID: Infinity,
    FWD: Infinity,
  };

  for (const player of players) {
    if (player.price < cheapest[player.position]) cheapest[player.position] = player.price;
  }

  for (const position of POSITIONS) {
    if (!Number.isFinite(cheapest[position])) cheapest[position] = 0;
  }

  return cheapest;
}

/**
 * Money that must be left untouched to fill the squad's remaining empty slots.
 *
 * Without this you can spend the entire budget on twelve players and then
 * find the last three slots unfillable, with every candidate greyed out and no
 * explanation — which is exactly the dead end this was reported as. FPL's own
 * game reserves the floor price of each outstanding slot, and so does this.
 *
 * @param exclude Slot being filled right now, which is paid for separately.
 */
export function reserveForEmptySlots(
  squad: Squad,
  cheapest: Record<Position, number>,
  exclude?: { position: Position; index: number },
): number {
  let reserve = 0;

  for (const position of POSITIONS) {
    squad.picks[position].forEach((id, index) => {
      if (id !== undefined) return;
      if (exclude && exclude.position === position && exclude.index === index) return;
      reserve += cheapest[position];
    });
  }

  return Math.round(reserve * 10) / 10;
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
  position: Position,
  index: number,
  squad: Squad,
  byId: Map<number, Player>,
  cheapest?: Record<Position, number>,
): string | null {
  if (player.position !== position) return `${player.web_name} is a ${player.position}`;

  const occupant = squad.picks[position][index];
  if (allIds(squad).includes(player.id) && occupant !== player.id) {
    return "Already in your squad";
  }

  const without = withoutPlayer(squad, position, index);
  const summary = summarise(without, byId);

  const spare = Math.round((BUDGET - summary.cost) * 10) / 10;

  if (summary.cost + player.price > BUDGET + 1e-9) {
    return `£${player.price.toFixed(1)}m — you have £${spare.toFixed(1)}m`;
  }

  // Affordable on its own, but only if the slots still to be filled can be
  // afforded too. Buying here at the cost of stranding three empty slots is
  // not a legal squad, it is a dead end.
  if (cheapest) {
    const reserve = reserveForEmptySlots(squad, cheapest, { position, index });
    if (summary.cost + player.price + reserve > BUDGET + 1e-9) {
      const affordable = Math.round((spare - reserve) * 10) / 10;
      return `£${player.price.toFixed(1)}m — only £${affordable.toFixed(1)}m spare once the rest of the squad is covered`;
    }
  }

  if ((summary.clubCounts.get(player.team) ?? 0) >= MAX_PER_CLUB) {
    return `Already have ${MAX_PER_CLUB} from ${player.team}`;
  }

  return null;
}

/**
 * Projected points for the gameweek.
 *
 * Only starters count and the captain doubles, matching how FPL actually
 * scores — so the number means something rather than being a sum of
 * everything you own.
 */
export function projectedPoints(
  squad: Squad,
  byId: Map<number, Player>,
  gameweekIndex: number,
): number {
  let total = 0;

  for (const id of squad.starters) {
    const points = byId.get(id)?.proj?.[gameweekIndex] ?? 0;
    total += id === squad.captain ? points * 2 : points;
  }

  return Math.round(total * 10) / 10;
}
