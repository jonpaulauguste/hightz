/**
 * Price changes, as FPL itself publishes them.
 *
 * Since 2026/27 the game's own API says how far each player is towards a
 * change (`price_change_percent`), where it expects him to be at the next one
 * (`price_change_projections`), and when the next ones happen
 * (`price_change_deadlines`). Everything here reads those; nothing is
 * estimated by us.
 *
 * Money is in tenths of a million throughout, as FPL stores it, so that the
 * sell-on arithmetic stays in whole numbers.
 */

import { pack, type Packed } from "./packed";
import type { Position } from "./types";

export interface PriceRow {
  id: number;
  web_name: string;
  team: string;
  team_code: number | null;
  position: Position;
  /** FPL's availability flag: "a" is available, "u" has left the league. */
  status: string;
  cost: number;
  /** Change since the season began, so `cost - cost_start` is the opening price. */
  cost_start: number;
  /** Transfers in less transfers out, this gameweek. */
  net: number;
  /** Percent of the way to a change: 100 rises, -100 falls. */
  progress: number;
  /** Where FPL expects `progress` to be at the next change. */
  projected: number;
  /** FPL's own call for the next change, -5 (drop) to 5 (rise). */
  likelihood: number;
  /** Set while his price cannot move. */
  locked_until: string | null;
  /** FPL has no figure for him yet. */
  calibrating: boolean;
}

export interface PriceChange {
  id: number;
  at: string;
  from: number;
  to: number;
}

export interface PricePayload {
  /** When FPL last recalculated, which it does every 15 minutes. */
  updated_at: string | null;
  /** The next few change times, soonest first. */
  deadlines: string[];
  players: Packed<PriceRow>;
  /** Newest first, or null when FPL's list could not be read. */
  changes: Packed<PriceChange> | null;
}

/* --- Reading FPL's response ---------------------------------------------- */

interface UpstreamElement {
  id: number;
  web_name: string;
  team: number;
  team_code?: number;
  element_type: number;
  status: string;
  removed?: boolean;
  now_cost: number;
  cost_change_start: number;
  transfers_in_event: number;
  transfers_out_event: number;
  price_change_percent?: string | number | null;
  price_change_projections?: Array<{ projected_percent: string | number; likelihood: number }> | null;
  price_change_locked_until?: string | null;
  price_change_calibrating?: boolean;
}

export interface UpstreamBootstrap {
  elements?: UpstreamElement[];
  teams?: Array<{ id: number; short_name: string }>;
  game_config?: {
    settings?: { price_change_deadlines?: string[] };
    status?: { price_change_last_updated?: string };
  };
}

export type UpstreamChange = { element: number; changed_at: string; cost_before: number; cost_after: number };

const POSITIONS: Record<number, Position> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };

const number = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * FPL's bootstrap and change list, cut down to what the price pages draw.
 *
 * Null when no player carries a progress figure: the field has gone or been
 * renamed, and a table of zeros would read as "nobody is moving".
 */
export function pricePayload(bootstrap: UpstreamBootstrap, changes: UpstreamChange[] | null): PricePayload | null {
  const elements = (bootstrap.elements ?? []).filter((e) => !e.removed && POSITIONS[e.element_type]);
  if (!elements.some((e) => e.price_change_percent != null)) return null;
  const teams = new Map((bootstrap.teams ?? []).map((t) => [t.id, t.short_name]));

  const players = elements.map((e): PriceRow => {
    const next = e.price_change_projections?.[0];
    const progress = number(e.price_change_percent);
    return {
      id: e.id,
      web_name: e.web_name,
      team: teams.get(e.team) ?? "",
      team_code: e.team_code ?? null,
      position: POSITIONS[e.element_type],
      status: e.status,
      cost: e.now_cost,
      cost_start: number(e.cost_change_start),
      net: number(e.transfers_in_event) - number(e.transfers_out_event),
      progress,
      projected: next ? number(next.projected_percent) : progress,
      likelihood: number(next?.likelihood),
      locked_until: e.price_change_locked_until ?? null,
      calibrating: Boolean(e.price_change_calibrating),
    };
  });

  return {
    updated_at: bootstrap.game_config?.status?.price_change_last_updated ?? null,
    deadlines: bootstrap.game_config?.settings?.price_change_deadlines ?? [],
    players: pack(players),
    changes:
      changes &&
      pack(
        changes
          .map((c): PriceChange => ({ id: c.element, at: c.changed_at, from: c.cost_before, to: c.cost_after }))
          .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
      ),
  };
}

/* --- Status --------------------------------------------------------------- */

export type PriceStatus = "very-rise" | "rise" | "hold" | "drop" | "very-drop" | "calibrating" | "locked";

/** The game's own wording rules: only its two strongest calls each way are a call. */
export function priceStatus(
  row: Pick<PriceRow, "likelihood" | "locked_until" | "calibrating">,
  now: number | null,
): PriceStatus {
  if (lockedDays(row.locked_until, now) !== null) return "locked";
  if (row.calibrating) return "calibrating";
  if (row.likelihood >= 5) return "very-rise";
  if (row.likelihood === 4) return "rise";
  if (row.likelihood === -4) return "drop";
  if (row.likelihood <= -5) return "very-drop";
  return "hold";
}

/** Whole days until a locked price can move, or null if it can move now. Zero when the clock is not known yet. */
export function lockedDays(until: string | null, now: number | null): number | null {
  if (until === null) return null;
  const at = Date.parse(until);
  if (!Number.isFinite(at)) return null;
  if (now === null) return 0;
  return at > now ? Math.ceil((at - now) / 86_400_000) : null;
}

/* --- Filtering and sorting ------------------------------------------------ */

export type Direction = "all" | "rise" | "drop" | "locked";
export type Group = "all" | "mine" | Position;
export type SortKey = "player" | "status" | "progress" | "projected" | "net" | "cost" | "paid" | "sell";
export interface Sort {
  /** `magnitude` is the opening order: closest to a change first, either way. */
  key: SortKey | "magnitude";
  ascending: boolean;
}

/** A player as the table shows him, with what his owner paid and would get. */
export interface BoardRow extends PriceRow {
  paid: number | null;
  sell: number | null;
  mine: boolean;
}

/** Lower case with accents removed, so "Muharemovic" finds Muharemović. */
export function searchable(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ø/g, "o")
    .replace(/đ/g, "d")
    .replace(/ł/g, "l")
    .replace(/ß/g, "ss");
}

export function matches(row: Pick<PriceRow, "web_name" | "team" | "position">, mine: boolean, query: string, group: Group) {
  if (group === "mine" ? !mine : group !== "all" && row.position !== group) return false;
  const needle = searchable(query.trim());
  return !needle || searchable(row.web_name).includes(needle) || row.team.toLowerCase().includes(needle);
}

export function inDirection(row: PriceRow, direction: Direction, now: number | null): boolean {
  switch (direction) {
    case "all":
      return true;
    case "locked":
      return lockedDays(row.locked_until, now) !== null;
    case "rise":
      return row.progress > 0;
    case "drop":
      return row.progress < 0;
  }
}

/** Sorted copy. Players with nothing in the column go last whichever way it is sorted. */
export function sortRows(rows: BoardRow[], sort: Sort): BoardRow[] {
  const value = (row: BoardRow): number | string | null => {
    switch (sort.key) {
      case "player":
        return searchable(row.web_name);
      case "status":
        return row.likelihood;
      case "magnitude":
        return Math.abs(row.progress);
      default:
        return row[sort.key];
    }
  };
  const way = sort.ascending ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === null || y === null) return x === y ? a.id - b.id : x === null ? 1 : -1;
    const order =
      typeof x === "string" ? x.localeCompare(String(y), "en") : x - (y as number);
    // Ties (hundreds of players sit on the same likelihood) fall back to who is closest.
    return order * way || Math.abs(b.progress) - Math.abs(a.progress) || a.id - b.id;
  });
}

/* --- What a manager paid -------------------------------------------------- */

/**
 * What FPL pays for a player: his price if it has fallen since you bought
 * him, otherwise what you paid plus half the rise, rounded down to £0.1m.
 */
export function sellingPrice(paid: number, cost: number): number {
  return cost <= paid ? cost : paid + Math.floor((cost - paid) / 2);
}

export interface UpstreamTransfer {
  element_in: number;
  element_in_cost: number;
  element_out: number;
  event: number;
  time: string;
}

export interface Purchases {
  gameweek: number;
  /** Whether the team was picked for Gameweek 1, at the season's opening prices. */
  from_start: boolean;
  /** Each player owned, and what he cost in tenths; null if he has been there since the team was made. */
  paid: Array<{ id: number; cost: number | null }>;
}

/**
 * What a team paid for each player in it, from its public transfer history.
 *
 * Transfers made in a Free Hit week are left out: that squad reverts, and the
 * original players come back at the price first paid for them. Checked on
 * 2026-12-31 against 167 real sales by 13 teams, where FPL records the selling
 * price: every one agreed.
 */
export function purchases(
  owned: number[],
  transfers: UpstreamTransfer[],
  freeHits: number[],
): Purchases["paid"] {
  const paid = new Map<number, number>();
  const kept = transfers
    .filter((t) => !freeHits.includes(t.event))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  for (const t of kept) {
    paid.delete(t.element_out);
    paid.set(t.element_in, t.element_in_cost);
  }
  return owned.map((id) => ({ id, cost: paid.get(id) ?? null }));
}

/** Add what the reader paid and would get. A price that cannot be known stays null. */
export function boardRows(players: PriceRow[], team: Purchases | null): BoardRow[] {
  const owned = new Map(team?.paid.map((p) => [p.id, p.cost]));
  return players.map((row) => {
    const mine = owned.has(row.id);
    const paid = mine ? (owned.get(row.id) ?? (team?.from_start ? row.cost - row.cost_start : null)) : null;
    return { ...row, mine, paid, sell: paid === null ? null : sellingPrice(paid, row.cost) };
  });
}

/* --- When ----------------------------------------------------------------- */

/** The next change after `now` (ms), or null if FPL has not listed one. */
export function nextChange(deadlines: string[], now: number): number | null {
  const ahead = deadlines.map((d) => Date.parse(d)).filter((at) => at > now);
  if (ahead.length > 0) return Math.min(...ahead);
  // A list from before the last change it names: they run daily, so carry it on.
  const last = Math.max(...deadlines.map((d) => Date.parse(d)).filter(Number.isFinite));
  if (!Number.isFinite(last)) return null;
  const day = 86_400_000;
  return last + (Math.floor((now - last) / day) + 1) * day;
}

/** Whether prices have changed since these figures were worked out. */
export function beforeLastChange(updatedAt: string | null, deadlines: string[], now: number): boolean {
  const next = nextChange(deadlines, now);
  return updatedAt !== null && next !== null && Date.parse(updatedAt) < next - 86_400_000;
}

/** "00:59:56" */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export const pounds = (tenths: number): string => `£${(tenths / 10).toFixed(1)}m`;

/** "+171.5%", "−126.4%", "0.0%" */
export function percent(value: number): string {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}%`;
}
