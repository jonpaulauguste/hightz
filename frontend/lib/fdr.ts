/** Fixture difficulty: how it looks, and how a run of matches is scored. */

import type { TickerCell } from "@/lib/types";

/**
 * How kind the three gameweeks from `index` are, higher being easier. Every
 * match adds, so a double counts twice and a blank gameweek adds nothing.
 */
export function nextThreeScore(fixtures: TickerCell[][] | undefined, index: number): number {
  return (fixtures ?? [])
    .slice(index, index + 3)
    .flat()
    .reduce((sum, match) => sum + (6 - match.difficulty), 0);
}

/**
 * Flat colour per difficulty step, plus the text colour that sits on it.
 *
 * Diverging, with a grey middle: a neutral fixture should recede so the eye
 * lands on the genuinely easy and genuinely hard runs. Text colour is chosen
 * per step for WCAG AA at the cells' small sizes: dark on both greens (10.4
 * and 6.3:1), light on the grey and the two reds (8.9, 4.7 and 8.6:1).
 */
export const FDR_STYLE: Record<number, string> = {
  1: "bg-fdr-1 text-ink",
  2: "bg-fdr-2 text-ink",
  3: "bg-fdr-3 text-chalk",
  4: "bg-fdr-4 text-chalk",
  5: "bg-fdr-5 text-chalk",
};

export const FDR_LABEL: Record<number, string> = {
  1: "Easiest",
  2: "Easy",
  3: "Neutral",
  4: "Hard",
  5: "Hardest",
};

/** The difficulty as a coloured bar under a cell that is otherwise muted. */
export const FDR_BAR: Record<number, string> = {
  1: "border-fdr-1",
  2: "border-fdr-2",
  3: "border-fdr-3",
  4: "border-fdr-4",
  5: "border-fdr-5",
};

export function fdrBar(difficulty: number): string {
  return FDR_BAR[Math.round(difficulty)] ?? FDR_BAR[3];
}

export function fdrStyle(difficulty: number): string {
  return FDR_STYLE[Math.round(difficulty)] ?? FDR_STYLE[3];
}
