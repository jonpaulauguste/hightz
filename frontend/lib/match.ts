/**
 * The arithmetic and wording behind the match view, kept out of the
 * components so it can be tested.
 */

import { ordinal } from "./luck";
import type { ClubForm, MatchOdds } from "./types";

/** "53%" — whole percentages; the odds are not precise past that. */
export function pct(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/**
 * Win, draw and loss as whole percentages that add up to exactly 100.
 *
 * Rounding each on its own can give 99 or 101, which looks like an error on a
 * bar that is meant to be the whole. Largest remainders absorb the difference.
 */
export function outcomeShares(odds: MatchOdds): [number, number, number] {
  const raw = [odds.homeWin, odds.draw, odds.awayWin].map((p) => p * 100);
  const floors = raw.map(Math.floor);
  let spare = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - floors[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (spare <= 0) break;
    floors[i] += 1;
    spare -= 1;
  }
  return [floors[0], floors[1], floors[2]];
}

/** A rank out of twenty, with a word for the ends of the table. */
export function rankPhrase(rank: number): string {
  if (rank === 1) return "best in the league";
  if (rank === 20) return "worst in the league";
  return ordinal(rank);
}

/** "1.70 created a game (6th), 0.81 allowed (best in the league)". */
export function formSummary(form: ClubForm): string {
  const { xg, xgc, rankXg, rankXgc } = form.season;
  return `${xg.toFixed(2)} xG created a game (${rankPhrase(rankXg)}), ${xgc.toFixed(2)} allowed (${rankPhrase(rankXgc)})`;
}

/** "W", "D" or "L" for one result. */
export function resultLetter(goals: number, conceded: number): "W" | "D" | "L" {
  if (goals > conceded) return "W";
  return goals === conceded ? "D" : "L";
}
