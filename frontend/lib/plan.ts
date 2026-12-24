/**
 * A transfer plan across the next few gameweeks.
 *
 * The squad rules (formations, legal elevens, the club limit) live in
 * lib/squad.ts. This is the layer on top that makes the planner a *planner*:
 * a base squad, then per gameweek a set of transfers and a chip, resolved in
 * order into what the team, the bank and the free transfers look like each
 * week, and what it is projected to score.
 *
 * Everything here is pure, so every rule is a unit test rather than a hope.
 *
 * Two assumptions, both forced by what FPL makes public:
 * - **Sale value is the current price.** FPL pays half of any rise since
 *   purchase, but purchase prices are only visible to the logged-in owner.
 * - **Free transfers roll over one per week, up to five, and survive a
 *   Wildcard or Free Hit** (the rules since 2024/25).
 */

import type { Outlook } from "@/lib/transfer-outlook";
import {
  allIds,
  BUDGET,
  emptySquad,
  ensureLegalXI,
  MAX_PER_CLUB,
  normalise,
  positionOf,
  POSITIONS,
  type Squad,
  summarise,
} from "./squad";
import type { ChipRule, Player } from "./types";

export type ChipName = "wildcard" | "freehit" | "bboost" | "3xc";

export const CHIP_NAMES: ChipName[] = ["wildcard", "freehit", "bboost", "3xc"];

export const CHIP_LABELS: Record<ChipName, string> = {
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};

/** Points docked per transfer beyond the free ones. */
export const HIT_COST = 4;

export const MAX_FREE_TRANSFERS = 5;

export interface Transfer {
  out: number;
  in: number;
}

export interface WeekPlan {
  transfers: Transfer[];
  chip: ChipName | null;
  /** A chosen eleven for this week; repaired if transfers make it illegal. */
  starters?: number[];
  captain?: number | null;
  vice?: number | null;
  /** Outfield substitutes in the order they come on. */
  bench?: number[];
}

export interface Plan {
  /** The squad before the first planned gameweek. */
  base: Squad;
  /** £m in the bank before the first planned gameweek. */
  bank: number;
  /** Free transfers available in the first planned gameweek. */
  freeTransfers: number;
  /** Chips already played this season, before the plan starts. */
  usedChips: Array<{ name: ChipName; event: number }>;
  /** Keyed by gameweek id. */
  weeks: Record<string, WeekPlan>;
  /** Overall rank when the team was loaded, for ownership near you. */
  rank?: number;
  /**
   * The FPL team and confirmed gameweek the base squad was loaded from.
   * Absent for a squad built by hand. Lets the planner bring the squad up to
   * date when a newer gameweek has been confirmed, rather than planning from
   * a team that no longer exists.
   */
  source?: PlanSource;
}

export interface PlanSource {
  teamId: string;
  gameweek: number;
}

export interface WeekState {
  gameweek: number;
  /** Index into each player's `proj`. */
  index: number;
  squad: Squad;
  bank: number;
  freeTransfers: number;
  made: number;
  /** Points docked for this week's extra transfers. */
  hitPoints: number;
  chip: ChipName | null;
  /** Projected points, after hits. */
  xp: number;
  /** The transfers that actually applied; stale ones are reported instead. */
  transfers: Transfer[];
  problems: string[];
}

export const EMPTY_WEEK: WeekPlan = { transfers: [], chip: null };

const round1 = (value: number) => Math.round(value * 10) / 10;

const proj = (player: Player | undefined, index: number) => player?.proj?.[index] ?? 0;

/** Free transfers for next week, given this week's. */
export function freeTransfersAfter(
  available: number,
  made: number,
  chip: ChipName | null,
  max = MAX_FREE_TRANSFERS,
): number {
  if (chip === "wildcard" || chip === "freehit") return Math.min(max, available + 1);
  return Math.min(max, Math.max(0, available - made) + 1);
}

/** Points docked this week. A Wildcard or Free Hit makes every transfer free. */
export function hitPoints(available: number, made: number, chip: ChipName | null): number {
  if (chip === "wildcard" || chip === "freehit") return 0;
  return Math.max(0, made - available) * HIT_COST;
}

/** What the squad scores: starters, the captain doubled (tripled), and the bench on a Bench Boost. */
export function weekPoints(
  squad: Squad,
  byId: Map<number, Player>,
  index: number,
  chip: ChipName | null,
): number {
  let total = 0;
  for (const id of squad.starters) {
    const points = proj(byId.get(id), index);
    const multiplier = id === squad.captain ? (chip === "3xc" ? 3 : 2) : 1;
    total += points * multiplier;
  }
  if (chip === "bboost") {
    const starting = new Set(squad.starters);
    for (const id of allIds(squad)) {
      if (!starting.has(id)) total += proj(byId.get(id), index);
    }
  }
  return round1(total);
}

/** The starter with the highest projection this week. */
export function bestCaptain(squad: Squad, byId: Map<number, Player>, index: number): number | null {
  let best: number | null = null;
  let top = -Infinity;
  for (const id of squad.starters) {
    const points = proj(byId.get(id), index);
    if (points > top) {
      top = points;
      best = id;
    }
  }
  return best;
}

/**
 * The vice-captain: the best starter after the captain, preferring one from
 * another club, so a postponed match or a rested front line cannot take out
 * both armbands at once.
 */
export function bestVice(squad: Squad, byId: Map<number, Player>, index: number): number | null {
  const captainTeam = squad.captain === null ? undefined : byId.get(squad.captain)?.team;
  const ranked = squad.starters
    .filter((id) => id !== squad.captain)
    .sort((a, b) => proj(byId.get(b), index) - proj(byId.get(a), index) || a - b);
  return ranked.find((id) => byId.get(id)?.team !== captainTeam) ?? ranked[0] ?? null;
}

/**
 * The outfield substitutes in the order they come on: any the reader has
 * ordered first, as they ordered them, then the rest by projection.
 */
export function benchOrder(
  squad: Squad,
  byId: Map<number, Player>,
  index: number,
  wanted: number[] = [],
): number[] {
  const starting = new Set(squad.starters);
  const outfield = allIds(squad).filter((id) => !starting.has(id) && byId.get(id)?.position !== "GKP");
  const kept = wanted.filter((id) => outfield.includes(id));
  const rest = outfield
    .filter((id) => !kept.includes(id))
    .sort((a, b) => proj(byId.get(b), index) - proj(byId.get(a), index) || a - b);
  return [...kept, ...rest];
}

/**
 * Optimise one gameweek: the best legal eleven, the captain and vice-captain,
 * and the bench in the order it should come on. Replaces any manual choices,
 * which is the point of pressing the button.
 */
export function optimiseWeek(
  week: WeekPlan,
  squad: Squad,
  byId: Map<number, Player>,
  index: number,
): WeekPlan {
  const lineup = bestLineup(squad, byId, index);
  return {
    ...week,
    starters: lineup.starters,
    captain: lineup.captain,
    vice: bestVice(lineup, byId, index),
    bench: benchOrder(lineup, byId, index),
  };
}

/** The best legal eleven and captain for one gameweek, ignoring any manual choices. */
export function bestLineup(squad: Squad, byId: Map<number, Player>, index: number): Squad {
  const lineup = ensureLegalXI({ ...squad, starters: [], captain: null }, byId, index);
  return { ...lineup, captain: bestCaptain(lineup, byId, index) };
}

/** Swap one player for another in the same slot; the newcomer inherits a starting place. */
export function swapIn(squad: Squad, out: number, incoming: number): Squad | null {
  const position = positionOf(squad, out);
  if (position === null) return null;

  const slots = [...squad.picks[position]];
  slots[slots.indexOf(out)] = incoming;

  return {
    picks: { ...squad.picks, [position]: slots },
    starters: squad.starters.map((id) => (id === out ? incoming : id)),
    captain: squad.captain === out ? null : squad.captain,
  };
}

/**
 * Add a transfer to a week, kept *net*.
 *
 * Selling a player you bought this same week re-points that transfer rather
 * than stacking a second one, and selling him back for the player he replaced
 * cancels it: FPL counts net changes at the deadline, so A→B then B→C is one
 * transfer (A→C), and A→B→A is none.
 */
export function withTransfer(week: WeekPlan, out: number, incoming: number): WeekPlan {
  const transfers = [...week.transfers];
  const boughtThisWeek = transfers.findIndex((t) => t.in === out);

  if (boughtThisWeek >= 0) {
    const original = transfers[boughtThisWeek];
    // Replaced by someone else sold this week: the two transfers become one.
    const chained = transfers.findIndex((t) => t.out === incoming);
    if (chained >= 0 && chained !== boughtThisWeek) {
      const merged = { out: original.out, in: transfers[chained].in };
      return { ...week, transfers: [...transfers.filter((_, i) => i !== boughtThisWeek && i !== chained), merged] };
    }
    if (original.out === incoming) transfers.splice(boughtThisWeek, 1);
    else transfers[boughtThisWeek] = { out: original.out, in: incoming };
    return { ...week, transfers };
  }

  // Buying back someone sold this week: the sale and the purchase collapse.
  const soldThisWeek = transfers.findIndex((t) => t.out === incoming);
  if (soldThisWeek >= 0) {
    const replacement = transfers[soldThisWeek].in;
    transfers.splice(soldThisWeek, 1);
    if (replacement !== out) transfers.push({ out, in: replacement });
    return { ...week, transfers };
  }

  return { ...week, transfers: [...transfers, { out, in: incoming }] };
}

export function withoutTransfer(week: WeekPlan, index: number): WeekPlan {
  return { ...week, transfers: week.transfers.filter((_, i) => i !== index) };
}

/**
 * Resolve the plan, gameweek by gameweek.
 *
 * Each week starts from the squad and bank the previous week ended with — or,
 * after a Free Hit, from the squad before it, because a Free Hit squad lasts
 * one week and then reverts.
 */
export function resolve(plan: Plan, horizon: number[], byId: Map<number, Player>): WeekState[] {
  const states: WeekState[] = [];
  let squad = plan.base;
  let bank = plan.bank;
  let available = plan.freeTransfers;

  horizon.forEach((gameweek, index) => {
    const week = plan.weeks[String(gameweek)] ?? EMPTY_WEEK;
    const problems: string[] = [];
    const applied: Transfer[] = [];
    let current = squad;
    let money = bank;

    for (const transfer of week.transfers) {
      const outgoing = byId.get(transfer.out);
      const incoming = byId.get(transfer.in);
      const owned = allIds(current);
      const next =
        outgoing && incoming && outgoing.position === incoming.position && !owned.includes(transfer.in)
          ? swapIn(current, transfer.out, transfer.in)
          : null;

      if (!next) {
        problems.push(
          `${incoming?.web_name ?? "A player"} for ${outgoing?.web_name ?? "a player"} no longer applies — an earlier week changed the squad.`,
        );
        continue;
      }
      current = next;
      money = round1(money + outgoing!.price - incoming!.price);
      applied.push(transfer);
    }

    if (week.starters) current = { ...current, starters: week.starters };
    current = ensureLegalXI(current, byId, index);

    const wanted = week.captain !== undefined ? week.captain : current.captain;
    current = {
      ...current,
      captain:
        wanted !== null && current.starters.includes(wanted)
          ? wanted
          : bestCaptain(current, byId, index),
    };
    const wantedVice = week.vice;
    current = {
      ...current,
      vice:
        wantedVice !== undefined &&
        wantedVice !== null &&
        wantedVice !== current.captain &&
        current.starters.includes(wantedVice)
          ? wantedVice
          : bestVice(current, byId, index),
      bench: benchOrder(current, byId, index, week.bench),
    };

    const owned = allIds(current);
    if (owned.length < 15) problems.push(`${15 - owned.length} empty ${owned.length === 14 ? "slot" : "slots"} in the squad.`);
    if (money < -1e-9) problems.push(`£${Math.abs(money).toFixed(1)}m over budget.`);

    const clubs = new Map<string, number>();
    for (const id of owned) {
      const team = byId.get(id)?.team;
      if (team) clubs.set(team, (clubs.get(team) ?? 0) + 1);
    }
    for (const [team, count] of clubs) {
      if (count > MAX_PER_CLUB) problems.push(`${count} players from ${team}; the limit is ${MAX_PER_CLUB}.`);
    }

    const hits = hitPoints(available, applied.length, week.chip);
    states.push({
      gameweek,
      index,
      squad: current,
      bank: money,
      freeTransfers: available,
      made: applied.length,
      hitPoints: hits,
      chip: week.chip,
      xp: round1(weekPoints(current, byId, index, week.chip) - hits),
      transfers: applied,
      problems,
    });

    if (week.chip !== "freehit") {
      squad = current;
      bank = money;
    }
    available = freeTransfersAfter(available, applied.length, week.chip);
  });

  return states;
}

export interface ChipOption {
  name: ChipName;
  available: boolean;
  reason?: string;
}

/**
 * Which chips can be played in a gameweek.
 *
 * FPL now gives each chip twice, once per half of the season. A chip copy is
 * spent if it was played before the plan started or is planned in another
 * week of the same half.
 */
export function chipOptions(
  rules: ChipRule[],
  used: Plan["usedChips"],
  weeks: Plan["weeks"],
  gameweek: number,
): ChipOption[] {
  return CHIP_NAMES.map((name) => {
    const copy = rules.find(
      (rule) =>
        rule.name === name &&
        (rule.start_event ?? 1) <= gameweek &&
        gameweek <= (rule.stop_event ?? 38),
    );
    if (!copy) return { name, available: false, reason: "Not available this gameweek" };

    const inWindow = (event: number) =>
      (copy.start_event ?? 1) <= event && event <= (copy.stop_event ?? 38);

    if (used.some((chip) => chip.name === name && inWindow(chip.event))) {
      return { name, available: false, reason: "Already played this half" };
    }
    const plannedElsewhere = Object.entries(weeks).some(
      ([week, plan]) => Number(week) !== gameweek && plan.chip === name && inWindow(Number(week)),
    );
    if (plannedElsewhere) return { name, available: false, reason: "Planned in another week" };

    return { name, available: true };
  });
}

/**
 * Why `candidate` cannot replace `outId` this week, or null if he can.
 *
 * The budget is this week's bank plus the outgoing player's sale value, so it
 * already reflects any other transfer planned for the same week.
 */
export function transferRejection(
  state: WeekState,
  outId: number,
  candidate: Player,
  byId: Map<number, Player>,
): string | null {
  const outgoing = byId.get(outId);
  if (!outgoing) return "Pick a player to replace first";
  if (candidate.position !== outgoing.position) return `${candidate.web_name} is a ${candidate.position}`;

  const owned = allIds(state.squad);
  if (owned.includes(candidate.id)) return "Already in your squad";

  const budget = round1(state.bank + outgoing.price);
  if (candidate.price > budget + 1e-9) {
    return `£${candidate.price.toFixed(1)}m — you have £${budget.toFixed(1)}m`;
  }

  const fromClub = owned.filter((id) => id !== outId && byId.get(id)?.team === candidate.team).length;
  if (fromClub >= MAX_PER_CLUB) return `Already have ${MAX_PER_CLUB} from ${candidate.team}`;

  return null;
}

export interface Suggestion {
  out: number;
  in: number;
  /** Projected points gained over the rest of the plan. */
  gain: number;
  /** After a hit, if this would be one. */
  net: number;
  /** The part of `gain` from the first gameweek alone: all that waiting a week gives up. */
  now: number;
  /**
   * Differential mode only: projected points gained against a band, each
   * player's points discounted by that band's ownership of him, after any hit.
   */
  rankGain?: number;
}

export interface SuggestOptions {
  /**
   * Weigh each player's projected points, e.g. by `1 - EO/100` against a
   * rank band. Suggestions are then ranked by the weighted gain, which is
   * reported as `rankGain`; `gain` stays the plain projected-points gain.
   */
  weight?: (player: Player) => number;
  /** Bookings and recent minutes: a likely ban is taken off the projection. */
  outlook?: Outlook;
  /** Leave out anyone with an hour in fewer than this many recent matches. Needs `outlook`. */
  nailedOnly?: number;
}

/** Projected points over a run of gameweeks, less what a ban is likely to cost. */
function projected(player: Player, from: number, to: number, outlook?: Outlook): number {
  const ban = outlook?.bans[player.id]?.chance;
  let total = 0;
  for (let i = from; i < to; i++) total += proj(player, i) * (1 - (ban?.[i] ?? 0));
  return total;
}

/**
 * Points of hits a set of moves would add to a week.
 *
 * Counted net, as withTransfer keeps them: selling someone bought this week,
 * or buying back someone sold, re-points a transfer already made.
 */
function addedHits(state: WeekState): (moves: Array<{ out: number; in: number }>) => number {
  const bought = new Set(state.transfers.map((t) => t.in));
  const sold = new Set(state.transfers.map((t) => t.out));
  const now = hitPoints(state.freeTransfers, state.made, state.chip);
  return (moves) => {
    let made = state.made;
    for (const move of moves) made += 1 - (bought.has(move.out) ? 1 : 0) - (sold.has(move.in) ? 1 : 0);
    return Math.max(0, hitPoints(state.freeTransfers, made, state.chip) - now);
  };
}

/**
 * The best single transfers for a week: for each player you own, the best
 * affordable, legal replacement, judged over every remaining gameweek in the
 * plan rather than just this one.
 */
export function suggestTransfers(
  state: WeekState,
  players: Player[],
  byId: Map<number, Player>,
  horizonLength: number,
  limit = 5,
  { weight, outlook, nailedOnly }: SuggestOptions = {},
): Suggestion[] {
  const owned = allIds(state.squad);
  const ownedSet = new Set(owned);
  const clubs = new Map<string, number>();
  for (const id of owned) {
    const team = byId.get(id)?.team;
    if (team) clubs.set(team, (clubs.get(team) ?? 0) + 1);
  }

  const remaining = (player: Player) => projected(player, state.index, horizonLength, outlook);

  const hitsFor = addedHits(state);
  const score = (player: Player) => remaining(player) * (weight ? weight(player) : 1);
  const suggestions: Suggestion[] = [];

  for (const id of owned) {
    const outgoing = byId.get(id);
    if (!outgoing) continue;
    const budget = state.bank + outgoing.price;
    const baseline = remaining(outgoing);
    const baseScore = score(outgoing);

    let best: Suggestion | null = null;
    let bestScore = -Infinity;
    for (const candidate of players) {
      if (candidate.position !== outgoing.position || ownedSet.has(candidate.id)) continue;
      if (nailedOnly !== undefined && (outlook?.hours[candidate.id] ?? 0) < nailedOnly) continue;
      if (candidate.price > budget + 1e-9) continue;
      const sameClub = candidate.team === outgoing.team ? 1 : 0;
      if ((clubs.get(candidate.team) ?? 0) - sameClub >= MAX_PER_CLUB) continue;

      const value = score(candidate) - baseScore;
      if (value > bestScore) {
        const hit = hitsFor([{ out: id, in: candidate.id }]);
        bestScore = value;
        const gain = round1(remaining(candidate) - baseline);
        best = {
          out: id,
          in: candidate.id,
          gain,
          net: round1(gain - hit),
          now: round1(
            projected(candidate, state.index, state.index + 1, outlook) -
              projected(outgoing, state.index, state.index + 1, outlook),
          ),
          ...(weight ? { rankGain: round1(value - hit) } : {}),
        };
      }
    }
    // Default mode keeps its rule: a gain that rounds to zero is no gain.
    if (best && (weight ? bestScore > 0 : best.gain > 0)) suggestions.push(best);
  }

  const rank = (s: Suggestion) => (weight ? (s.rankGain ?? 0) : s.net);
  return suggestions.sort((a, b) => rank(b) - rank(a)).slice(0, limit);
}

/** Two or three transfers made together, judged as one. */
export interface MoveSet {
  moves: Array<{ out: number; in: number }>;
  /** Projected points gained over the horizon, all moves together. */
  gain: number;
  /** Points spent on hits: −4 for each move beyond the free transfers. */
  hits: number;
  /** `gain` less `hits`. */
  net: number;
  /** Differential mode only: the weighted gain, after hits. */
  rankGain?: number;
  /** £m left in the bank after every move. */
  bank: number;
}

// How many replacements per outgoing player the combined search considers:
// the best by projected gain, plus a few cheaper "enablers" that free money
// for another move.
const PER_OUT = 10;
const ENABLERS = 3;
const ENABLER_SAVING = 1;
// Never consider a replacement this much dearer than the player leaving,
// however much another move could free.
const MAX_STRETCH = 8;
const POOL = { 2: 200, 3: 90 } as const;

/**
 * The best sets of `size` transfers made in the same week.
 *
 * Unlike suggestTransfers, the budget is pooled: one sale can pay for another
 * purchase, so a downgrade that funds a big upgrade is found. A set counts
 * hits for every move beyond the free transfers left, keeps to three per
 * club, and only includes a move that loses points if the set cannot be
 * afforded without it. Two sets never share the same outgoing players.
 */
export function suggestMoves(
  state: WeekState,
  players: Player[],
  byId: Map<number, Player>,
  horizonLength: number,
  size: 2 | 3,
  { weight, outlook, nailedOnly, limit = 3 }: SuggestOptions & { limit?: number } = {},
): MoveSet[] {
  const owned = allIds(state.squad);
  const ownedSet = new Set(owned);
  const clubs = new Map<string, number>();
  for (const id of owned) {
    const team = byId.get(id)?.team;
    if (team) clubs.set(team, (clubs.get(team) ?? 0) + 1);
  }
  const remaining = (player: Player) => projected(player, state.index, horizonLength, outlook);
  const score = (player: Player) => remaining(player) * (weight ? weight(player) : 1);

  type Move = { out: Player; in: Player; value: number; gain: number; cost: number };
  const moves: Move[] = [];
  for (const id of owned) {
    const outgoing = byId.get(id);
    if (!outgoing) continue;
    const candidates: Move[] = [];
    for (const candidate of players) {
      if (candidate.position !== outgoing.position || ownedSet.has(candidate.id)) continue;
      if (nailedOnly !== undefined && (outlook?.hours[candidate.id] ?? 0) < nailedOnly) continue;
      const cost = round1(candidate.price - outgoing.price);
      if (cost > state.bank + MAX_STRETCH) continue;
      candidates.push({
        out: outgoing,
        in: candidate,
        value: score(candidate) - score(outgoing),
        gain: remaining(candidate) - remaining(outgoing),
        cost,
      });
    }
    candidates.sort((a, b) => b.value - a.value);
    moves.push(...candidates.slice(0, PER_OUT));
    moves.push(...candidates.filter((m) => m.cost <= -ENABLER_SAVING).slice(0, ENABLERS));
  }
  moves.sort((a, b) => b.value - a.value);
  const pool = [...new Set(moves)].slice(0, POOL[size]);

  const hitsFor = addedHits(state);
  const affordable = (set: Move[]) => set.reduce((sum, m) => sum + m.cost, 0) <= state.bank + 1e-9;
  const legal = (set: Move[]) => {
    const outs = new Set(set.map((m) => m.out.id));
    const ins = new Set(set.map((m) => m.in.id));
    if (outs.size !== set.length || ins.size !== set.length) return false;
    if (!affordable(set)) return false;
    const count = new Map(clubs);
    for (const m of set) count.set(m.out.team, (count.get(m.out.team) ?? 0) - 1);
    for (const m of set) {
      const n = (count.get(m.in.team) ?? 0) + 1;
      if (n > MAX_PER_CLUB) return false;
      count.set(m.in.team, n);
    }
    // A move that loses points has to be paying for another one.
    return set.every((m) => m.value > 0 || !affordable(set.filter((other) => other !== m)));
  };

  const found: Array<{ set: Move[]; value: number; hits: number }> = [];
  const consider = (set: Move[]) => {
    if (!legal(set)) return;
    const value = set.reduce((sum, m) => sum + m.value, 0);
    const hits = hitsFor(set.map((m) => ({ out: m.out.id, in: m.in.id })));
    if (value - hits <= 0) return;
    found.push({ set, value, hits });
  };
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      if (pool[i].out === pool[j].out) continue;
      if (size === 2) {
        consider([pool[i], pool[j]]);
        continue;
      }
      for (let k = j + 1; k < pool.length; k++) {
        if (pool[k].out === pool[i].out || pool[k].out === pool[j].out) continue;
        consider([pool[i], pool[j], pool[k]]);
      }
    }
  }

  found.sort((a, b) => b.value - b.hits - (a.value - a.hits));
  const seen = new Set<string>();
  const result: MoveSet[] = [];
  for (const { set, value, hits } of found) {
    const outs = set
      .map((m) => m.out.id)
      .sort((a, b) => a - b)
      .join(",");
    if (seen.has(outs)) continue;
    seen.add(outs);
    const gain = round1(set.reduce((sum, m) => sum + m.gain, 0));
    result.push({
      moves: set.map((m) => ({ out: m.out.id, in: m.in.id })),
      gain,
      hits,
      net: round1(gain - hits),
      ...(weight ? { rankGain: round1(value - hits) } : {}),
      bank: round1(state.bank - set.reduce((sum, m) => sum + m.cost, 0)),
    });
    if (result.length === limit) break;
  }
  return result;
}

/** A row of `/entry/{id}/history/`'s `current` array. */
export interface HistoryWeek {
  event: number;
  event_transfers: number;
}

/**
 * Free transfers available for the gameweek after the last one in history.
 *
 * Replays the season: none are needed before a manager's first deadline, one
 * arrives for each week after, unused ones roll over up to five, and a
 * Wildcard or Free Hit spends none. It cannot see the transfers someone has
 * made but not yet confirmed, so the planner lets you correct it.
 */
export function freeTransfersFromHistory(
  history: HistoryWeek[],
  chips: Array<{ name: string; event: number }>,
  max = MAX_FREE_TRANSFERS,
): number {
  const weeks = [...history].sort((a, b) => a.event - b.event);
  if (weeks.length === 0) return 1;

  const chipAt = new Map(chips.map((chip) => [chip.event, chip.name]));
  let available = 1;
  for (const week of weeks.slice(1)) {
    const chip = chipAt.get(week.event);
    const played = chip === "wildcard" || chip === "freehit" ? (chip as ChipName) : null;
    available = freeTransfersAfter(available, week.event_transfers, played, max);
  }
  return available;
}

export function emptyPlan(): Plan {
  return { base: emptySquad(), bank: BUDGET, freeTransfers: 1, usedChips: [], weeks: {} };
}

const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

/**
 * A plan read back from browser storage, checked field by field.
 *
 * Storage is writable by anyone at the keyboard and survives across releases,
 * so what comes back is untrusted input, not the type it was saved as.
 * Anything malformed is dropped rather than cast and passed on.
 */
export function normalisePlan(raw: unknown, byId: Map<number, Player>): Plan {
  if (!raw || typeof raw !== "object") return emptyPlan();
  const input = raw as Record<string, unknown>;

  const base = normalise(input.base, byId);
  const bank =
    typeof input.bank === "number" && Number.isFinite(input.bank)
      ? round1(input.bank)
      : round1(BUDGET - summarise(base, byId).cost);
  const free = Number(input.freeTransfers);
  const freeTransfers = Number.isInteger(free) ? Math.min(Math.max(free, 0), MAX_FREE_TRANSFERS) : 1;

  const usedChips = Array.isArray(input.usedChips)
    ? input.usedChips.filter(
        (chip): chip is { name: ChipName; event: number } =>
          !!chip &&
          (CHIP_NAMES as unknown[]).includes((chip as { name?: unknown }).name) &&
          isId((chip as { event?: unknown }).event),
      )
    : [];

  const weeks: Plan["weeks"] = {};
  if (input.weeks && typeof input.weeks === "object") {
    for (const [key, value] of Object.entries(input.weeks as Record<string, unknown>)) {
      if (!isId(Number(key)) || !value || typeof value !== "object") continue;
      const week = value as Record<string, unknown>;
      weeks[key] = {
        transfers: Array.isArray(week.transfers)
          ? week.transfers
              .filter((t) => t && isId((t as Transfer).out) && isId((t as Transfer).in))
              .map((t) => ({ out: (t as Transfer).out, in: (t as Transfer).in }))
          : [],
        chip: (CHIP_NAMES as unknown[]).includes(week.chip) ? (week.chip as ChipName) : null,
        ...(Array.isArray(week.starters) ? { starters: week.starters.filter(isId) } : {}),
        ...(isId(week.captain) || week.captain === null ? { captain: week.captain as number | null } : {}),
        ...(isId(week.vice) || week.vice === null ? { vice: week.vice as number | null } : {}),
        ...(Array.isArray(week.bench) ? { bench: week.bench.filter(isId) } : {}),
      };
    }
  }

  const rank = isId(input.rank) ? input.rank : undefined;
  const rawSource = input.source as { teamId?: unknown; gameweek?: unknown } | undefined;
  const source =
    rawSource &&
    typeof rawSource.teamId === "string" &&
    /^\d{1,12}$/.test(rawSource.teamId) &&
    isId(rawSource.gameweek)
      ? { teamId: rawSource.teamId, gameweek: rawSource.gameweek }
      : undefined;

  return {
    base,
    bank,
    freeTransfers,
    usedChips,
    weeks,
    ...(rank ? { rank } : {}),
    ...(source ? { source } : {}),
  };
}

/**
 * The fifteen a stored plan fields in one gameweek, as FPL-style picks.
 *
 * For pages that only need to know who you will field — the ownership page
 * comparing your team with the top managers' — without the planner's full
 * player data. Transfers in every planned week up to and including this one
 * are applied in order; the week's chosen eleven and captain win if it has
 * them. Multipliers follow the game: 2 for the captain (3 with Triple
 * Captain), 1 for starters, 0 for the bench (1 with Bench Boost).
 *
 * @param raw The stored plan: untrusted, so validated here.
 * @param gameweek The gameweek to field.
 * @param known Ids of every current player; anything else is dropped.
 * @returns Fifteen picks, or null if there is no complete squad to read.
 */
export function plannedPicks(
  raw: unknown,
  gameweek: number,
  known: Set<number>,
): Array<{ element: number; multiplier: number }> | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as { base?: unknown; weeks?: unknown };
  const base = input.base as Partial<Squad> | undefined;
  if (!base?.picks || typeof base.picks !== "object") return null;

  const valid = (id: unknown): id is number => isId(id) && known.has(id);
  const picks = Object.fromEntries(
    POSITIONS.map((position) => {
      const slots = (base.picks as Record<string, unknown>)[position];
      return [position, Array.isArray(slots) ? slots.map((id) => (valid(id) ? id : undefined)) : []];
    }),
  ) as Squad["picks"];
  let squad: Squad = {
    picks,
    starters: Array.isArray(base.starters) ? base.starters.filter(valid) : [],
    captain: valid(base.captain) ? base.captain : null,
  };
  if (allIds(squad).length !== 15) return null;

  const weeks = (input.weeks && typeof input.weeks === "object" ? input.weeks : {}) as Record<string, unknown>;
  let chip: ChipName | null = null;

  for (const key of Object.keys(weeks).map(Number).filter((gw) => isId(gw) && gw <= gameweek).sort((a, b) => a - b)) {
    const week = weeks[String(key)] as Partial<WeekPlan> | undefined;
    for (const transfer of Array.isArray(week?.transfers) ? week.transfers : []) {
      if (!valid(transfer?.out) || !valid(transfer?.in) || allIds(squad).includes(transfer.in)) continue;
      squad = swapIn(squad, transfer.out, transfer.in) ?? squad;
    }
    if (key === gameweek) {
      if (Array.isArray(week?.starters) && week.starters.length === 11) {
        squad = { ...squad, starters: week.starters.filter(valid) };
      }
      if (week && valid(week.captain)) squad = { ...squad, captain: week.captain };
      chip = (CHIP_NAMES as unknown[]).includes(week?.chip) ? (week?.chip as ChipName) : null;
    }
  }

  const starting = new Set(squad.starters);
  return allIds(squad).map((element) => ({
    element,
    multiplier:
      element === squad.captain
        ? chip === "3xc"
          ? 3
          : 2
        : starting.has(element) || chip === "bboost"
          ? 1
          : 0,
  }));
}
