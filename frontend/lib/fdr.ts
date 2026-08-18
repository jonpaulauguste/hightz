/** Fixture difficulty rating presentation. */

/**
 * Flat colour per difficulty step, plus the text colour that sits on it.
 *
 * 3 is deliberately a dull grey rather than a yellow: a neutral fixture should
 * recede so the eye lands on the genuinely easy and genuinely hard runs. A
 * five-step rainbow would make every cell shout equally loudly.
 */
export const FDR_STYLE: Record<number, string> = {
  1: "bg-fdr-1 text-ink",
  2: "bg-fdr-2 text-ink",
  3: "bg-fdr-3 text-chalk",
  4: "bg-fdr-4 text-ink",
  5: "bg-fdr-5 text-ink",
};

export const FDR_LABEL: Record<number, string> = {
  1: "Easiest",
  2: "Easy",
  3: "Neutral",
  4: "Hard",
  5: "Hardest",
};

export function fdrStyle(difficulty: number): string {
  return FDR_STYLE[Math.round(difficulty)] ?? FDR_STYLE[3];
}
