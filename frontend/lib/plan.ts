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
 * A sale raises the selling price, not the market price: half of any rise since
 * purchase. FPL shows purchase prices only to the owner, but they follow from
 * the public transfer history; without them (a hand-built squad) a player
 * sells at today's price.
 *
 * One assumption, forced by what FPL makes public:
 * - **Free transfers roll over one per week, up to five.** A Wildcard or Free
 *   Hit week keeps the ones saved but adds none, so four before it are four
 *   after it (the rules since 2024/25).
 */

import { sellingPrice } from "./prices";
import type { Outlook } from "@/lib/transfer-outlook";
import {
  allIds,
  BUDGET,
  emptySquad,
  ensureLegalXI,
  FORMATION_LIMITS,
  MAX_PER_CLUB,
  normalise,
  positionOf,
  POSITIONS,
  canSubstitute,
  type Squad,
  STARTING_XI,
  substitute,
  summarise,
} from "./squad";
import type { ChipRule, Player, Position } from "./types";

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

/** What each player was bought for, by id, in tenths of £m as FPL stores money. */
export type Paid = Record<string, number>;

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
  /**
   * Purchase prices for the base squad, which set what each player sells for.
   * Absent for a squad built by hand, or loaded before these were kept.
   */
  paid?: Paid;
  /** Overall rank when the team was loaded, for ownership near you. */
  rank?: number;
  /**
   * The FPL team and confirmed gameweek the base squad was loaded from.
   * Absent for a squad built by hand. Lets the planner bring the squad up to
   * date when a newer gameweek has been confirmed, rather than planning from
   * a team that no longer exists.
   */
  source?: PlanSource;
  /**
   * The last gameweek already counted into the squad, bank and free transfers
   * without FPL having confirmed it (see rollPlan). Kept apart from `source`,
   * so the plan still reads as behind until FPL has.
   */
  rolledTo?: number;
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
  /** Purchase prices for this week's squad. */
  paid: Paid;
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

const tenths = (value: number) => Math.round(value * 10);

/** What selling a player raises: his price, less half of any rise since he was bought. */
export function sellPrice(paid: Paid | undefined, player: Player): number {
  const cost = paid?.[player.id];
  return cost === undefined ? player.price : sellingPrice(cost, tenths(player.price)) / 10;
}

/**
 * What signing a player costs this week. One sold this week is not really
 * gone yet: taking him back costs what his sale raised.
 */
function signingPrice(state: WeekState, player: Player): number {
  return state.transfers.some((t) => t.out === player.id) ? sellPrice(state.paid, player) : player.price;
}

const proj = (player: Player | undefined, index: number) => player?.proj?.[index] ?? 0;

/** Free transfers for next week, given this week's. A Wildcard or Free Hit uses up the one that week would have added. */
export function freeTransfersAfter(
  available: number,
  made: number,
  chip: ChipName | null,
  max = MAX_FREE_TRANSFERS,
): number {
  if (chip === "wildcard" || chip === "freehit") return Math.min(max, Math.max(1, available));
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

/** Captain a player. If he was the vice-captain, the two trade armbands. */
export function withCaptain(week: WeekPlan, squad: Squad, id: number): WeekPlan {
  return { ...week, captain: id, ...(squad.vice === id && { vice: squad.captain }) };
}

/** Make a player vice-captain. If he was the captain, the two trade armbands. */
export function withVice(week: WeekPlan, squad: Squad, id: number): WeekPlan {
  return { ...week, vice: id, ...(squad.captain === id && { captain: squad.vice }) };
}

/** The two outfield substitutes' places in the order, or null if either is not one. */
function benchPlaces(squad: Squad, a: number, b: number): [number, number] | null {
  const places: [number, number] = [(squad.bench ?? []).indexOf(a), (squad.bench ?? []).indexOf(b)];
  return places.includes(-1) ? null : places;
}

/**
 * Swap two players: a starter with a substitute, or two substitutes' places
 * in the order they come on. Null if the eleven would be illegal.
 *
 * The captain is left out of the saved week, so one chosen in an earlier week
 * still carries through. If he is the one benched, `resolve` picks another.
 */
export function withSwap(
  week: WeekPlan,
  squad: Squad,
  a: number,
  b: number,
  byId: Map<number, Player>,
): WeekPlan | null {
  const places = benchPlaces(squad, a, b);
  if (places) {
    const bench = [...squad.bench!];
    [bench[places[0]], bench[places[1]]] = [b, a];
    return { ...week, bench };
  }
  const swapped = substitute(squad, a, b, byId) ?? substitute(squad, b, a, byId);
  return swapped && { ...week, starters: swapped.starters };
}

/** Everyone in the squad this player can swap with. */
export function swapPartners(squad: Squad, id: number, byId: Map<number, Player>): Set<number> {
  return new Set(
    allIds(squad).filter(
      (other) => other !== id && (benchPlaces(squad, id, other) !== null || canSubstitute(squad, id, other, byId)),
    ),
  );
}

/**
 * Who goes off if a substitute is brought on: the lowest-projected starter he
 * can legally replace, the captain only if there is nobody else. Null if he
 * already starts.
 */
export function starterToReplace(
  squad: Squad,
  id: number,
  byId: Map<number, Player>,
  index: number,
): number | null {
  const worth = (other: number) => proj(byId.get(other), index) + (other === squad.captain ? 1000 : 0);
  return (
    squad.starters
      .filter((other) => substitute(squad, other, id, byId) !== null)
      .sort((a, b) => worth(a) - worth(b))[0] ?? null
  );
}

/**
 * Projected points this week from the armband alone if a player wore it
 * instead of the captain. Bringing him on from the bench is a separate gain:
 * folding it in would make a weak captain look like a good one.
 *
 * @param played The chip that would then be played, if it is changing too.
 */
export function captainGain(
  squad: Squad,
  id: number,
  byId: Map<number, Player>,
  index: number,
  chip: ChipName | null,
  played = chip,
): number {
  const extra = (name: ChipName | null) => (name === "3xc" ? 2 : 1);
  const captain = squad.captain === null ? undefined : byId.get(squad.captain);
  return round1(extra(played) * proj(byId.get(id), index) - extra(chip) * proj(captain, index));
}

/** The last week, as an index into `states`, that a player keeps an armband from week `from` without a break. */
export function armbandUntil(states: WeekState[], from: number, id: number, role: "captain" | "vice"): number {
  let last = from;
  while (states[last + 1]?.squad[role] === id) last++;
  return last;
}

/** Points that selling this player would cost. Changing a signing made this week adds nothing. */
export function transferCost(state: WeekState, out: number): number {
  if (state.transfers.some((t) => t.in === out)) return 0;
  return hitPoints(state.freeTransfers, state.made + 1, state.chip) - hitPoints(state.freeTransfers, state.made, state.chip);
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

/** Give one player's place in a saved eleven and bench order to another. */
function handOver(week: WeekPlan, from: number, to: number): WeekPlan {
  const pass = (ids: number[]) => [...new Set(ids.map((id) => (id === from ? to : id)))];
  return {
    ...week,
    ...(week.starters && { starters: pass(week.starters) }),
    ...(week.bench && { bench: pass(week.bench) }),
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
export function withTransfer(saved: WeekPlan, out: number, incoming: number): WeekPlan {
  const week = handOver(saved, out, incoming);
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
  const undone = week.transfers[index];
  const kept = { ...week, transfers: week.transfers.filter((_, i) => i !== index) };
  return undone ? handOver(kept, undone.in, undone.out) : kept;
}

/**
 * Resolve the plan, gameweek by gameweek.
 *
 * Each week starts from the squad and bank the previous week ended with — or,
 * after a Free Hit, from the squad before it, because a Free Hit squad lasts
 * one week and then reverts.
 *
 * @param from Where `horizon` starts in each player's `proj`.
 */
export function resolve(plan: Plan, horizon: number[], byId: Map<number, Player>, from = 0): WeekState[] {
  const states: WeekState[] = [];
  let squad = plan.base;
  let bank = plan.bank;
  let paid = plan.paid ?? {};
  let available = plan.freeTransfers;
  // The last vice-captain the reader chose. Automatic picks are not carried:
  // each week without a choice gets its own best.
  let chosenVice: number | null = plan.base.vice ?? null;

  horizon.forEach((gameweek, at) => {
    const index = from + at;
    let week = plan.weeks[String(gameweek)] ?? EMPTY_WEEK;
    const problems: string[] = [];
    const applied: Transfer[] = [];
    let current = squad;
    let money = bank;
    let bought = paid;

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
      money = round1(money + sellPrice(bought, outgoing!) - incoming!.price);
      bought = { ...bought, [transfer.in]: tenths(incoming!.price) };
      applied.push(transfer);
    }
    // An eleven saved before a transfer names the player sold; his place is the signing's.
    for (const { out, in: signing } of applied) week = handOver(week, out, signing);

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
    const wantedVice = week.vice === undefined ? chosenVice : week.vice;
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
      paid: bought,
      freeTransfers: available,
      made: applied.length,
      hitPoints: hits,
      chip: week.chip,
      xp: round1(weekPoints(current, byId, index, week.chip) - hits),
      transfers: applied,
      problems,
    });

    if (week.chip !== "freehit") {
      chosenVice = wantedVice;
      squad = current;
      bank = money;
      paid = bought;
    }
    available = freeTransfersAfter(available, applied.length, week.chip);
  });

  return states;
}

/**
 * Move a plan on past the gameweeks whose deadlines have gone.
 *
 * One FPL has confirmed is already in the squad, bank and free transfers, so
 * what was planned for it is dropped. One it has not is assumed to have gone
 * as planned: squad, bank and free transfers become what the plan left after
 * it, and its chip counts as played. `rolledTo` records that, so a plan saved
 * and read again is not given another free transfer for the same week.
 *
 * Armbands carry on only if they were chosen: the automatic ones are that
 * week's best, not next week's. A squad still being built had no gameweek to
 * play, so nothing in it changes.
 *
 * @param horizon The gameweeks `proj` covers, as exported.
 * @param passed How many of those, from the first, have passed.
 */
export function rollPlan(plan: Plan, horizon: number[], passed: number, byId: Map<number, Player>): Plan {
  if (horizon.length === 0) return plan;
  const last = passed > 0 ? horizon[passed - 1] : horizon[0] - 1;
  const gone = [...Object.keys(plan.weeks).map(Number).filter((gw) => gw <= last), ...horizon.slice(0, passed)];
  const counted = Math.max(plan.source?.gameweek ?? 0, plan.rolledTo ?? 0) || Math.min(last + 1, ...gone) - 1;

  const rolled: Plan = {
    ...plan,
    usedChips: [...plan.usedChips],
    weeks: Object.fromEntries(Object.entries(plan.weeks).filter(([gw]) => Number(gw) > last)),
    rolledTo: Math.max(last, plan.rolledTo ?? 0),
  };
  if (allIds(plan.base).length < 15) return rolled;

  // Every week in between, planned or not: each one brings a free transfer.
  for (let gameweek = counted + 1; gameweek <= last; gameweek++) {
    const { captain, vice, chip } = { captain: rolled.base.captain, vice: rolled.base.vice, ...plan.weeks[gameweek] };
    // A week the export no longer covers has no projections, and reads as none.
    const [state] = resolve({ ...rolled, weeks: plan.weeks }, [gameweek], byId, horizon.indexOf(gameweek));
    rolled.freeTransfers = freeTransfersAfter(state.freeTransfers, state.made, state.chip);
    if (chip) rolled.usedChips.push({ name: chip, event: gameweek });
    if (chip === "freehit") continue;

    const { picks, starters } = state.squad;
    rolled.base = { picks, starters, captain: state.squad.captain === captain ? captain : null, ...(vice && { vice }) };
    rolled.bank = state.bank;
    if (plan.paid) rolled.paid = state.paid;
  }
  return rolled;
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

  const budget = round1(state.bank + sellPrice(state.paid, outgoing));
  const cost = signingPrice(state, candidate);
  if (cost > budget + 1e-9) {
    return `£${cost.toFixed(1)}m — you have £${budget.toFixed(1)}m`;
  }

  const fromClub = owned.filter((id) => id !== outId && byId.get(id)?.team === candidate.team).length;
  if (fromClub >= MAX_PER_CLUB) return `Already have ${MAX_PER_CLUB} from ${candidate.team}`;

  return null;
}

export interface Suggestion {
  out: number;
  in: number;
  /** Projected points your best eleven gains over the rest of the plan. */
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

/** A player's worth to a suggestion: points in each gameweek judged, and how much they count. */
interface Rated {
  player: Player;
  /** Position, as an index into POSITIONS: 0 is the keeper. */
  line: number;
  /** Projected points per gameweek, less what a ban is likely to cost. */
  points: number[];
  weight: number;
}

function rate(player: Player, from: number, to: number, { outlook, weight }: SuggestOptions): Rated {
  const ban = outlook?.bans[player.id]?.chance;
  const points: number[] = [];
  for (let i = from; i < to; i++) points.push(proj(player, i) * (1 - (ban?.[i] ?? 0)));
  return { player, line: POSITIONS.indexOf(player.position), points, weight: weight ? weight(player) : 1 };
}

/** A move to value: the place in the fifteen it fills, and who fills it. */
interface Fill {
  slot: number;
  in: Rated;
}

const MINIMUM = POSITIONS.map((position) => FORMATION_LIMITS[position].min);
const FLEX = STARTING_XI - MINIMUM.reduce((sum, min) => sum + min, 0);

/**
 * What a squad is worth with some of its players replaced: the points of the
 * best legal eleven in each gameweek, so a player who would sit on the bench
 * adds nothing. A Bench Boost week counts all fifteen.
 *
 * The eleven is picked on projected points, as you would field it; weights
 * then apply to whoever starts. Going down the fifteen by points, a player
 * starts if their position is short of its minimum or one of the free places
 * is left. No maximum needs checking: only the keeper's can bind, and keepers
 * take no free place.
 *
 * The search calls this a hundred thousand times, so each gameweek's order is
 * sorted once and the replacements are merged into it.
 *
 * @returns A function from replacements (up to three) to `points`, and
 *   `value`, the same with weights.
 */
function squadValuer(squad: Rated[], weeks: number, chip: ChipName | null) {
  const orders = Array.from({ length: weeks }, (_, w) =>
    squad.map((_, slot) => slot).sort((a, b) => squad[b].points[w] - squad[a].points[w]),
  );
  // How many of the eleven must still come from each position.
  const short = [0, 0, 0, 0];

  return (fills: Fill[], from = 0, to = weeks): { points: number; value: number } => {
    let points = 0;
    let value = 0;
    let replaced = 0; // bit n: slot n has a new player
    for (const fill of fills) replaced |= 1 << fill.slot;

    for (let w = from; w < to; w++) {
      const everyone = chip === "bboost" && w === 0;
      const order = orders[w];
      let left = everyone ? order.length : STARTING_XI;
      let flex = FLEX;
      for (let i = 0; i < 4; i++) short[i] = MINIMUM[i];
      let unplaced = (1 << fills.length) - 1;
      let at = 0;
      while (left > 0) {
        while (at < order.length && replaced & (1 << order[at])) at++;
        let next = at < order.length ? squad[order[at]] : null;
        let chosen = -1;
        if (unplaced) {
          for (let i = 0; i < fills.length; i++) {
            if (unplaced & (1 << i) && (!next || fills[i].in.points[w] > next.points[w])) {
              next = fills[i].in;
              chosen = i;
            }
          }
        }
        if (!next) break;
        if (chosen >= 0) unplaced &= ~(1 << chosen);
        else at++;

        if (!everyone) {
          if (short[next.line] > 0) short[next.line]--;
          else if (flex > 0 && next.line > 0) flex--;
          else continue;
        }
        left--;
        points += next.points[w];
        value += next.points[w] * next.weight;
      }
    }
    return { points, value };
  };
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
 * affordable, legal replacement, judged by what your best eleven gains over
 * every remaining gameweek in the plan rather than just this one.
 */
export function suggestTransfers(
  state: WeekState,
  players: Player[],
  byId: Map<number, Player>,
  horizonLength: number,
  limit = 5,
  options: SuggestOptions = {},
): Suggestion[] {
  const { weight } = options;
  const market = openMarket(state, players, byId, horizonLength, options);
  const hitsFor = addedHits(state);
  const suggestions: Suggestion[] = [];

  for (const [slot, outgoing] of market.squad.entries()) {
    const out = outgoing.player;
    let best: Rated | null = null;
    let bestValue = 0;
    for (const candidate of market.candidates[out.position]) {
      if (signingPrice(state, candidate.player) > state.bank + sellPrice(state.paid, out) + 1e-9) continue;
      const sameClub = candidate.player.team === out.team ? 1 : 0;
      if ((market.clubs.get(candidate.player.team) ?? 0) - sameClub >= MAX_PER_CLUB) continue;
      const { value } = market.gain([{ slot, in: candidate }]);
      if (value > bestValue + 1e-9) {
        bestValue = value;
        best = candidate;
      }
    }
    if (!best) continue;

    const fills = [{ slot, in: best }];
    const hit = hitsFor([{ out: out.id, in: best.player.id }]);
    const gain = round1(market.gain(fills).points);
    // Default mode keeps its rule: a gain that rounds to zero is no gain.
    if (!weight && gain <= 0) continue;
    suggestions.push({
      out: out.id,
      in: best.player.id,
      gain,
      net: round1(gain - hit),
      now: round1(market.gain(fills, 0, 1).points),
      ...(weight ? { rankGain: round1(bestValue - hit) } : {}),
    });
  }

  const rank = (s: Suggestion) => (weight ? (s.rankGain ?? 0) : s.net);
  return suggestions.sort((a, b) => rank(b) - rank(a)).slice(0, limit);
}

/** Your fifteen and everyone you could buy, rated over the gameweeks being judged. */
function openMarket(
  state: WeekState,
  players: Player[],
  byId: Map<number, Player>,
  end: number,
  options: SuggestOptions,
) {
  const rated = (player: Player) => rate(player, state.index, end, options);
  const owned = new Set(allIds(state.squad));
  const squad: Rated[] = [];
  const clubs = new Map<string, number>();
  for (const id of owned) {
    const player = byId.get(id);
    if (!player) continue;
    squad.push(rated(player));
    clubs.set(player.team, (clubs.get(player.team) ?? 0) + 1);
  }

  const candidates: Record<Position, Rated[]> = { GKP: [], DEF: [], MID: [], FWD: [] };
  for (const player of players) {
    if (owned.has(player.id)) continue;
    if (options.nailedOnly !== undefined && (options.outlook?.hours[player.id] ?? 0) < options.nailedOnly) continue;
    candidates[player.position].push(rated(player));
  }

  const weeks = Math.max(0, end - state.index);
  const valuer = squadValuer(squad, weeks, state.chip);
  const all = valuer([]);
  const first = valuer([], 0, Math.min(1, weeks));
  /** What the best eleven gains from some replacements, over all the gameweeks or just the first. */
  const gain = (fills: Fill[], from = 0, to = weeks) => {
    const base = to === weeks ? all : first;
    const after = valuer(fills, from, Math.min(to, weeks));
    return { points: after.points - base.points, value: after.value - base.value };
  };
  return { squad, clubs, candidates, gain };
}

/** Two or three transfers made together, judged as one. */
export interface MoveSet {
  moves: Array<{ out: number; in: number }>;
  /** Projected points your best eleven gains over the horizon, all moves together. */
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
// the best by what they add on their own, plus a few cheaper "enablers" that
// free money for another move.
const PER_OUT = 10;
const ENABLERS = 3;
const ENABLER_SAVING = 1;
// Never consider a replacement this much dearer than the player leaving,
// however much another move could free.
const MAX_STRETCH = 8;
// Moves considered, besides the enablers, which are always kept.
const POOL = { 2: 200, 3: 60 } as const;
// Differential mode has to check every set of three, so it considers fewer.
const POOL_EVERY = 30;
const ENABLERS_EVERY = 1;

/**
 * The best sets of `size` transfers made in the same week.
 *
 * Unlike suggestTransfers, the budget is pooled: one sale can pay for another
 * purchase, so a downgrade that funds a big upgrade is found. A set is valued
 * whole, so two signings for one place are not both counted. It is charged
 * hits for every move beyond the free transfers left, keeps to three per
 * club, and only includes a move that adds nothing if the set cannot be
 * afforded without it. Two sets never share the same outgoing players.
 */
export function suggestMoves(
  state: WeekState,
  players: Player[],
  byId: Map<number, Player>,
  horizonLength: number,
  size: 2 | 3,
  { limit = 3, ...options }: SuggestOptions & { limit?: number } = {},
): MoveSet[] {
  const { weight } = options;
  const market = openMarket(state, players, byId, horizonLength, options);
  const every = weight !== undefined && size === 3;

  interface Move extends Fill {
    out: Player;
    /** What it adds on its own. */
    value: number;
    /** The most it can add to any set; see the search below. */
    ceiling: number;
    cost: number;
  }
  const best: Move[] = [];
  const enablers: Move[] = [];
  for (const [slot, outgoing] of market.squad.entries()) {
    const out = outgoing.player;
    const moves: Array<Move & { raw: number }> = [];
    for (const candidate of market.candidates[out.position]) {
      const cost = round1(signingPrice(state, candidate.player) - sellPrice(state.paid, out));
      if (cost > state.bank + MAX_STRETCH) continue;
      let raw = 0;
      let ceiling = 0;
      for (const [w, points] of candidate.points.entries()) {
        const change = points - outgoing.points[w];
        raw += change;
        ceiling += Math.max(0, change);
      }
      const fill = { slot, in: candidate };
      moves.push({ ...fill, out, cost, raw, ceiling: weight ? Infinity : ceiling, value: market.gain([fill]).value });
    }
    // Many bench swaps add nothing, so equals go to the better player.
    moves.sort((a, b) => b.value - a.value || b.raw - a.raw);
    best.push(...moves.slice(0, PER_OUT));
    enablers.push(...moves.filter((m) => m.cost <= -ENABLER_SAVING).slice(0, every ? ENABLERS_EVERY : ENABLERS));
  }
  best.sort((a, b) => b.value - a.value);
  const pool = [...new Set([...best.slice(0, every ? POOL_EVERY : POOL[size]), ...enablers])].sort((a, b) => b.ceiling - a.ceiling);

  const hitsFor = addedHits(state);
  const affordable = (set: Move[]) => set.reduce((sum, m) => sum + m.cost, 0) <= state.bank + 1e-9;
  const legal = (set: Move[]) => {
    for (let i = 0; i < set.length; i++) {
      for (let j = i + 1; j < set.length; j++) {
        if (set[i].slot === set[j].slot || set[i].in === set[j].in) return false;
      }
    }
    if (!affordable(set)) return false;
    return set.every(({ in: { player } }) => {
      let count = market.clubs.get(player.team) ?? 0;
      for (const m of set) count += (m.in.player.team === player.team ? 1 : 0) - (m.out.team === player.team ? 1 : 0);
      return count <= MAX_PER_CLUB;
    });
  };

  // The best sets so far, one per group of outgoing players, best first.
  const found: Array<{ set: Move[]; key: string; net: number; hits: number }> = [];
  const bar = () => (found.length === limit ? found[limit - 1].net : 0) + 1e-9;
  const consider = (set: Move[]) => {
    if (!legal(set)) return;
    const { value } = market.gain(set);
    if (value <= bar()) return;
    const hits = hitsFor(set.map((m) => ({ out: m.out.id, in: m.in.player.id })));
    const net = value - hits;
    if (net <= bar()) return;
    const key = set
      .map((m) => m.slot)
      .sort((a, b) => a - b)
      .join();
    const same = found.findIndex((other) => other.key === key);
    if (same >= 0 && found[same].net >= net) return;
    // A move that adds nothing has to be paying for another one.
    for (const move of set) {
      const rest = set.filter((other) => other !== move);
      if (affordable(rest) && value - market.gain(rest).value <= 1e-9) return;
    }
    if (same >= 0) found.splice(same, 1);
    found.push({ set, key, net, hits });
    found.sort((a, b) => b.net - a.net);
    found.length = Math.min(found.length, limit);
  };

  // Swapping one player for another never lifts the eleven by more than the
  // gap between them, so a set cannot beat what some of its moves are worth
  // plus the ceilings of the rest. The pool runs from the highest ceiling
  // down: once that sum falls short of the sets already found, so does
  // everything after it. Weights break that rule, so differential mode, with
  // infinite ceilings, checks every set.
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].ceiling * size <= bar()) break;
    for (let j = i + 1; j < pool.length; j++) {
      if (pool[i].value + pool[j].ceiling * (size - 1) <= bar()) break;
      if (pool[i].slot === pool[j].slot) continue;
      if (size === 2) {
        consider([pool[i], pool[j]]);
        continue;
      }
      const pair = weight ? Infinity : market.gain([pool[i], pool[j]]).value;
      for (let k = j + 1; k < pool.length; k++) {
        if (pair + pool[k].ceiling <= bar()) break;
        consider([pool[i], pool[j], pool[k]]);
      }
    }
  }

  return found.map(({ set, net, hits }) => {
    const gain = round1(market.gain(set).points);
    return {
      moves: set.map((m) => ({ out: m.out.id, in: m.in.player.id })),
      gain,
      hits,
      net: round1(gain - hits),
      ...(weight ? { rankGain: round1(net) } : {}),
      bank: round1(state.bank - set.reduce((sum, m) => sum + m.cost, 0)),
    };
  });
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
 * Wildcard or Free Hit week leaves the count as it was. It cannot see the transfers someone has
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
  const vice = (input.base as { vice?: unknown } | undefined)?.vice;
  if (isId(vice)) base.vice = vice;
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

  const paid =
    input.paid && typeof input.paid === "object"
      ? Object.fromEntries(
          Object.entries(input.paid).filter(
            (entry): entry is [string, number] => isId(Number(entry[0])) && isId(entry[1]),
          ),
        )
      : undefined;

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
    ...(paid ? { paid } : {}),
    ...(rank ? { rank } : {}),
    ...(source ? { source } : {}),
    ...(isId(input.rolledTo) ? { rolledTo: input.rolledTo } : {}),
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
    let eleven = Array.isArray(week?.starters) ? week.starters : [];
    for (const transfer of Array.isArray(week?.transfers) ? week.transfers : []) {
      if (!valid(transfer?.out) || !valid(transfer?.in) || allIds(squad).includes(transfer.in)) continue;
      const next = swapIn(squad, transfer.out, transfer.in);
      if (!next) continue;
      squad = next;
      eleven = eleven.map((id) => (id === transfer.out ? transfer.in : id));
    }
    if (key === gameweek) {
      if (eleven.length === STARTING_XI) {
        squad = { ...squad, starters: eleven.filter(valid) };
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
