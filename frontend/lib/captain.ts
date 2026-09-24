/**
 * The arithmetic behind the captaincy page, kept out of the component so it
 * can be tested.
 */

import type { CaptainEvidence, CaptainOption, CaptainWeek } from "./types";

/** "21%" — whole percentages; the simulation is not precise past that. */
export function pct(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** How a week splits: a blank, some returns, or a haul. Always sums to one. */
export function outcomes(option: CaptainOption): { blank: number; returns: number; haul: number } {
  const blank = Math.min(Math.max(option.pBlank, 0), 1);
  const haul = Math.min(Math.max(option.pHaul, 0), 1 - blank);
  return { blank, haul, returns: 1 - blank - haul };
}

/** Season totals for the record table. The crowd's column skips unknown weeks. */
export function recordTotals(record: CaptainWeek[]): { pick: number; crowd: number; best: number } {
  return record.reduce(
    (sum, week) => ({
      pick: sum.pick + week.pickPoints,
      crowd: sum.crowd + (week.crowdPoints ?? 0),
      best: sum.best + (week.bestPoints ?? 0),
    }),
    { pick: 0, crowd: 0, best: 0 },
  );
}

/** Placeholders for the footnote and the method panel. */
export function evidenceValues(evidence: CaptainEvidence, haul: number): Record<string, string | number> {
  const bins = evidence.calibration;
  const top = bins[bins.length - 1];
  const low = bins[0];
  const seasons = evidence.seasons;

  return {
    gameweeks: evidence.gameweeks,
    seasons: seasons.length ? `${seasons[0]} to ${seasons[seasons.length - 1]}` : "",
    scout: evidence.mean.scout.toFixed(2),
    owned: evidence.mean.most_owned.toFixed(2),
    topScorer: evidence.mean.top_scorer.toFixed(2),
    edge: `${evidence.edge_over_most_owned >= 0 ? "+" : "−"}${Math.abs(evidence.edge_over_most_owned).toFixed(2)}`,
    se: evidence.edge_se.toFixed(2),
    haul,
    topPredicted: top ? pct(top.predicted) : "",
    topObserved: top ? pct(top.observed) : "",
    lowPredicted: low ? pct(low.predicted) : "",
    lowObserved: low ? pct(low.observed) : "",
  };
}
