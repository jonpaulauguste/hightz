/**
 * Loading a real FPL team into the planner.
 *
 * Built from what is public without a login: the manager's season history
 * (bank, transfers per week, chips played), the picks for the last gameweek
 * whose deadline has passed, and the transfer history that shows what each
 * of those players cost. The picks for the *next* gameweek are
 * private until its deadline — which is exactly when a planner is used — so
 * the squad always comes from the most recent confirmed one.
 */

import { loadCached, loadEntry } from "./entry-cache";
import { unpack } from "./packed";
import { freeTransfersFromHistory, type ChipName, CHIP_NAMES, type HistoryWeek, type Paid, type Plan } from "./plan";
import type { PricePayload, Purchases } from "./prices";
import { allIds, emptySquad, ensureLegalXI, SQUAD_SHAPE, STARTING_XI, type Squad } from "./squad";
import type { Player, Position } from "./types";

export interface Pick {
  element: number;
  position: number;
  is_captain: boolean;
}

export interface PicksResponse {
  active_chip: string | null;
  entry_history: { bank: number };
  picks: Pick[];
}

export interface EntryResponse {
  entry: { name?: string; summary_overall_rank?: number | null };
  history: {
    current: Array<HistoryWeek & { bank: number }>;
    chips: Array<{ name: string; event: number }>;
  };
}

/** FPL orders picks 1-15, with 1-11 the starting eleven. */
export function squadFromPicks(picks: Pick[], byId: Map<number, Player>): Squad {
  const squad = emptySquad();
  const cursor: Record<Position, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };

  for (const pick of [...picks].sort((a, b) => a.position - b.position)) {
    const player = byId.get(pick.element);
    if (!player || cursor[player.position] >= SQUAD_SHAPE[player.position]) continue;
    squad.picks[player.position][cursor[player.position]++] = player.id;
  }

  const starters = picks
    .filter((pick) => pick.position <= STARTING_XI && byId.has(pick.element))
    .map((pick) => pick.element);
  const captain = picks.find((pick) => pick.is_captain)?.element ?? null;

  // A player who has since left the league leaves a hole; repairing the
  // eleven keeps the rest of the squad usable rather than refusing the import.
  return ensureLegalXI({ ...squad, starters, captain }, byId);
}

/** The gameweek whose squad to load: the latest one in the manager's history. */
export function confirmedGameweek(history: EntryResponse["history"]): number | null {
  const events = history.current.map((week) => week.event);
  return events.length ? Math.max(...events) : null;
}

/** Chips played so far, restricted to the four the planner knows about. */
export function playedChips(history: EntryResponse["history"]): Plan["usedChips"] {
  return (history.chips ?? [])
    .filter((chip): chip is { name: ChipName; event: number } =>
      (CHIP_NAMES as string[]).includes(chip.name),
    )
    .map((chip) => ({ name: chip.name, event: chip.event }));
}

export interface ImportedTeam {
  plan: Plan;
  gameweek: number;
  name: string;
  /** The latest gameweek was a Free Hit, so the squad is the one it reverted to. */
  revertedFreeHit: boolean;
}

async function getJson<T>(url: string): Promise<T> {
  // Not kept: "Load my team" has to ask again.
  const loaded = await loadCached(url, 0);
  if (!loaded.ok) throw new Error(loaded.message);
  return loaded.body as T;
}

/**
 * What the team paid for each player it owns, in tenths of £m.
 *
 * A player held since the opening deadline has no transfer on record: he cost
 * his opening price.
 *
 * @returns Undefined if it cannot be worked out just now. The squad is still
 *   usable, with everyone selling at today's price.
 */
export async function fetchPaid(teamId: string): Promise<Paid | undefined> {
  const [purchases, prices] = await Promise.all([
    loadCached(`/api/entry/${encodeURIComponent(teamId)}/purchases`),
    loadCached("/api/prices"),
  ]);
  if (!purchases.ok) return undefined;

  const { from_start, paid } = purchases.body as Purchases;
  if (from_start && !prices.ok && paid.some((player) => player.cost === null)) return undefined;
  const opening = new Map(
    prices.ok ? unpack((prices.body as PricePayload).players).map((p) => [p.id, p.cost - p.cost_start]) : [],
  );

  return Object.fromEntries(
    paid.flatMap(({ id, cost }) => {
      const price = cost ?? (from_start ? opening.get(id) : undefined);
      return price === undefined ? [] : [[String(id), price]];
    }),
  );
}

/**
 * Fetch a team and turn it into the start of a plan.
 *
 * A Free Hit squad lasts one week and then reverts — squad *and* bank — so
 * if the latest confirmed gameweek was a Free Hit, both come from the week
 * before it.
 */
export async function importTeam(teamId: string, byId: Map<number, Player>): Promise<ImportedTeam> {
  // Shared with every other component asking for this team on the page.
  const loaded = await loadEntry(teamId);
  if (!loaded.ok) throw new Error(loaded.message);
  const { entry, history } = loaded.body as EntryResponse;
  const gameweek = confirmedGameweek(history);
  if (gameweek === null) throw new Error("That team has not played a gameweek yet.");

  const paying = fetchPaid(teamId);
  let picks = await getJson<PicksResponse>(`/api/picks/${teamId}/${gameweek}`);
  const revertedFreeHit = picks.active_chip === "freehit" && gameweek > 1;
  if (revertedFreeHit) {
    picks = await getJson<PicksResponse>(`/api/picks/${teamId}/${gameweek - 1}`);
  }

  const paid = await paying;

  return {
    gameweek,
    name: entry.name ?? `Team ${teamId}`,
    revertedFreeHit,
    plan: {
      base: squadFromPicks(picks.picks, byId),
      bank: Math.round(picks.entry_history.bank) / 10,
      freeTransfers: freeTransfersFromHistory(history.current, history.chips ?? []),
      usedChips: playedChips(history),
      weeks: {},
      ...(paid ? { paid } : {}),
      ...(entry.summary_overall_rank ? { rank: entry.summary_overall_rank } : {}),
      source: { teamId, gameweek },
    },
  };
}

/**
 * How a stored plan relates to the team saved on the site.
 *
 * - `empty`: nothing planned; load the team.
 * - `current`: loaded from this team at its latest confirmed gameweek.
 * - `behind`: loaded from this team, but a newer gameweek has been confirmed
 *   since, so the base squad, bank and free transfers are out of date.
 * - `other`: built by hand, or loaded from a different team. Left alone.
 */
export type PlanStatus = "empty" | "current" | "behind" | "other";

export function planStatus(plan: Plan, teamId: string, confirmed: number): PlanStatus {
  const filled = Object.values(plan.base.picks).flat().some((id) => id !== undefined);
  if (!filled && Object.keys(plan.weeks).length === 0) return "empty";
  if (!plan.source || plan.source.teamId !== teamId) return "other";
  return plan.source.gameweek < confirmed ? "behind" : "current";
}

/**
 * The plan that says what your squad is right now.
 *
 * A transfer made for the next gameweek is private until its deadline, so the
 * planner is the only record of it: a plan of this team keeps what it holds
 * for `firstOpen`. Any other plan is a different squad, and the confirmed one
 * stands.
 *
 * @param planned The stored plan, already rolled past gone deadlines.
 * @param confirmed The imported team's plan, rolled the same way.
 */
export function squadPlan(planned: Plan, confirmed: Plan, status: PlanStatus, firstOpen: number): Plan {
  // A squad with a player missing is still being put together.
  if (status === "current" && allIds(planned.base).length === 15) {
    // A plan saved before purchase prices were kept borrows them.
    return planned.paid ? planned : { ...planned, paid: confirmed.paid };
  }
  if (status === "behind") return refreshPlan(planned, confirmed, firstOpen);
  return { ...confirmed, weeks: {} };
}

/**
 * Bring a plan up to date with a freshly imported team.
 *
 * The squad, bank, free transfers and chips come from FPL, because those
 * are now facts. What the reader planned for gameweeks that have not been
 * played is kept; anything planned for a gameweek that has passed is dropped,
 * since FPL now says what actually happened.
 */
export function refreshPlan(stored: Plan, imported: Plan, firstOpen: number): Plan {
  const weeks = Object.fromEntries(
    Object.entries(stored.weeks).filter(([gameweek]) => Number(gameweek) >= firstOpen),
  );
  return { ...imported, weeks };
}
