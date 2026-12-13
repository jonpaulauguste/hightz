import type { ScoutRecordWeek, TrackRecord } from "@/lib/types";

/** The better of the two naive pickers in a week; null when neither could pick. */
export function bestNaive(week: Pick<ScoutRecordWeek, "pointsSoFar" | "lastSeason">): number | null {
  const options = [week.pointsSoFar, week.lastSeason].filter((v): v is number => v !== null);
  return options.length ? Math.max(...options) : null;
}

/** Weeks the shortlist beat the better naive picker, and weeks it lost to it. Ties count for neither. */
export function headToHead(weeks: ScoutRecordWeek[]): { won: number; lost: number; played: number } {
  let won = 0;
  let lost = 0;
  let played = 0;
  for (const week of weeks) {
    const naive = bestNaive(week);
    if (naive === null) continue;
    played += 1;
    if (week.scout > naive) won += 1;
    else if (week.scout < naive) lost += 1;
  }
  return { won, lost, played };
}

/** How much smaller the minutes model's Brier score is than the naive one, as a whole percentage. */
export function brierGain(minutes: NonNullable<TrackRecord["minutes"]>): number {
  if (minutes.brierNaive <= 0) return 0;
  return Math.round((1 - minutes.brier / minutes.brierNaive) * 100);
}

/** A share as a whole percentage, or "—" with nothing to divide by. */
export function share(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—";
}

/** The season's mean of a nullable column, over the weeks that have it. */
export function meanOf(weeks: ScoutRecordWeek[], pick: (week: ScoutRecordWeek) => number | null): number | null {
  const values = weeks.map(pick).filter((v): v is number => v !== null);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
