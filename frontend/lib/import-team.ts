/**
 * Loading a real FPL team into the planner.
 *
 * Built from what is public without a login: the manager's season history
 * (bank, transfers per week, chips played) and the picks for the last
 * gameweek whose deadline has passed. The picks for the *next* gameweek are
 * private until its deadline — which is exactly when a planner is used — so
 * the squad always comes from the most recent confirmed one.
 */

import { loadEntry } from "./entry-cache";
import { freeTransfersFromHistory, type ChipName, CHIP_NAMES, type HistoryWeek, type Plan } from "./plan";
import { emptySquad, ensureLegalXI, SQUAD_SHAPE, STARTING_XI, type Squad } from "./squad";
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
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Could not load that team.");
  return body as T;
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

  let picks = await getJson<PicksResponse>(`/api/picks/${teamId}/${gameweek}`);
  const revertedFreeHit = picks.active_chip === "freehit" && gameweek > 1;
  if (revertedFreeHit) {
    picks = await getJson<PicksResponse>(`/api/picks/${teamId}/${gameweek - 1}`);
  }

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
