/**
 * The arithmetic behind the luck page, kept out of the component so it can be
 * tested: which players make each list, how a probability is worded, and how
 * a league rank is written when clubs are level.
 */

import type { Luck, LuckEvidence, LuckPlayer, LuckTeam, LuckWindow, Position } from "./types";

/** What a goal is worth by position. Keepers are not on the luck page. */
export const GOAL_POINTS: Record<Exclude<Position, "GKP">, number> = { DEF: 6, MID: 5, FWD: 4 };

export const ASSIST_POINTS = 3;

/** Below this, "1 in N" is a thing that happens every other week. */
const ROUTINE_ODDS = 3;

/** The conventional "would rarely happen by chance" line. */
export const UNUSUAL = 0.05;

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st, 22nd. */
export function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  const suffix = { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th";
  return `${n}${suffix}`;
}

/** A league rank, marked "=" when another club shares it. */
export function rankLabel(rank: number, allRanks: number[]): string {
  const shared = allRanks.filter((r) => r === rank).length > 1;
  return `${shared ? "=" : ""}${ordinal(rank)}`;
}

/**
 * "1 in N" for a tail probability, or null when it is too ordinary to state.
 *
 * Rounded to a number people say out loud: 1 in 7, 1 in 40, 1 in 300.
 */
export function oneIn(p: number): number | null {
  if (!(p > 0)) return Infinity;
  const n = 1 / p;
  if (n < ROUTINE_ODDS) return null;
  if (n < 20) return Math.round(n);
  if (n < 100) return Math.round(n / 5) * 5;
  if (n < 1000) return Math.round(n / 50) * 50;
  return Math.round(n / 500) * 500;
}

/**
 * The players for one side of the ledger.
 *
 * Only players who have actually gone that way are eligible: someone exactly
 * on their expected points is neither lucky nor owed, however short the list.
 */
export function ledger(
  players: LuckPlayer[],
  side: "over" | "under",
  position: Position | "ALL",
  limit: number,
): LuckPlayer[] {
  return players
    .filter((p) => position === "ALL" || p.position === position)
    .filter((p) => (side === "over" ? p.gap > 0 : p.gap < 0))
    .sort((a, b) => (side === "over" ? b.gap - a.gap : a.gap - b.gap))
    .slice(0, limit);
}

/** The club furthest above, and furthest below, its expected clean sheets. */
export function standouts(teams: LuckTeam[]): { lucky: LuckTeam; unlucky: LuckTeam } | null {
  if (teams.length === 0) return null;
  const sorted = [...teams].sort((a, b) => b.gap - a.gap);
  return { lucky: sorted[0], unlucky: sorted[sorted.length - 1] };
}

/**
 * How much of the gap carries into the next window, and the 95% margin on it.
 *
 * Both are relative to expected points' own weight in the same regression, so
 * "0%" means a point of luck is worth nothing next time and "100%" would mean
 * it is worth as much as a point of genuine chances.
 */
export function carryOver(evidence: LuckEvidence): { carry: string; margin: string } {
  const carry = Math.round(evidence.carry_over * 100);
  const margin = Math.round(((1.96 * evidence.gap_se) / evidence.xpts_coef) * 100);
  return { carry: `${Math.abs(carry) < 1 ? 0 : carry}%`, margin: `${margin}%` };
}

/** Every placeholder the method panel uses, for one window. */
export function methodValues(luck: Luck, window: LuckWindow): Record<string, string | number> {
  const { evidence } = luck;
  const deciles = evidence.deciles;
  const bottom = deciles[0];
  const top = deciles[deciles.length - 1];
  const { carry, margin } = carryOver(evidence);
  const seasons = evidence.seasons;

  return {
    ratio: luck.assistRatio.toFixed(2),
    qualifying: window.qualifying,
    unusual: window.unusualOver,
    chance: Math.round(window.qualifying * UNUSUAL),
    pairs: evidence.pairs.toLocaleString("en-GB"),
    seasons: seasons.length ? `${seasons[0]} to ${seasons[seasons.length - 1]}` : "",
    topPast: top?.pts90.toFixed(1) ?? "",
    topExpected: top?.xpts90.toFixed(1) ?? "",
    topNext: top?.pts90_next.toFixed(1) ?? "",
    bottomPast: bottom?.pts90.toFixed(1) ?? "",
    bottomExpected: bottom?.xpts90.toFixed(1) ?? "",
    bottomNext: bottom?.pts90_next.toFixed(1) ?? "",
    corrActual: evidence.corr_actual.toFixed(2),
    corrExpected: evidence.corr_expected.toFixed(2),
    carry,
    margin,
    teamActual: evidence.team_corr_actual.toFixed(2),
    teamExpected: evidence.team_corr_expected.toFixed(2),
    teamPersistence: evidence.team_persistence.toFixed(2),
  };
}

/** A signed figure: "+14.6", "−9.2" (a real minus sign, not a hyphen). */
export function signed(value: number, digits = 1): string {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return text;
  return value > 0 ? `+${text}` : `−${text}`;
}

/**
 * Where a player's gap came from: goals, and assists.
 *
 * The two add up to the whole gap. Assists are measured against the rescaled
 * xA, the same figure the gap itself uses.
 */
export function breakdown(player: LuckPlayer): { goals: number; assists: number } {
  const goalPoints = GOAL_POINTS[player.position as keyof typeof GOAL_POINTS] ?? 0;
  return {
    goals: (player.goals - player.xg) * goalPoints,
    assists: (player.assists - player.xaFpl) * ASSIST_POINTS,
  };
}

/** Columns of the clean-sheet table that can be sorted, and which way first. */
export const TEAM_SORTS = {
  name: { label: "Team", first: "asc" },
  played: { label: "P", first: "desc" },
  cleanSheets: { label: "CS", first: "desc" },
  xCleanSheets: { label: "Expected", first: "desc" },
  gap: { label: "±", first: "desc" },
  rankCleanSheets: { label: "CS rank", first: "asc" },
  xgcPerMatch: { label: "xGC / match", first: "asc" },
  rankXgc: { label: "xGC rank", first: "asc" },
  conceded: { label: "Conceded", first: "asc" },
  p: { label: "Odds", first: "asc" },
} as const satisfies Record<string, { label: string; first: "asc" | "desc" }>;

export type TeamSortKey = keyof typeof TEAM_SORTS;

/**
 * The clean-sheet table in any column's order.
 *
 * Each column's first click goes the way that column is read: ranks and
 * chances conceded from best to worst, counts from most to fewest, odds from
 * the least likely (most remarkable) up. Ties fall back to the club name so
 * the order never jitters between renders.
 */
export function sortTeams(teams: LuckTeam[], key: TeamSortKey, direction: "asc" | "desc"): LuckTeam[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...teams].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    const order =
      typeof left === "string" && typeof right === "string"
        ? left.localeCompare(right)
        : (left as number) - (right as number);
    return order !== 0 ? order * sign : a.name.localeCompare(b.name);
  });
}
