import { describe, expect, it } from "vitest";

import { bestNaive, brierGain, headToHead, meanOf, share } from "@/lib/track-record";
import type { ScoutRecordWeek } from "@/lib/types";

const week = (round: number, scout: number, pointsSoFar: number | null, lastSeason: number | null): ScoutRecordWeek => ({
  round,
  source: "replay",
  scout,
  scoutXp: 5,
  pointsSoFar,
  lastSeason,
  league: 1.3,
  rho: 0.6,
});

describe("track record", () => {
  it("compares against the better naive picker, skipping weeks neither could pick", () => {
    expect(bestNaive(week(1, 4, null, 3.9))).toBe(3.9);
    expect(bestNaive(week(1, 4, 4.2, 3.9))).toBe(4.2);
    expect(bestNaive(week(1, 4, null, null))).toBeNull();

    const weeks = [week(1, 3, null, 4), week(2, 5, 4, 4.5), week(3, 4, 4, 3), week(4, 1, null, null)];
    expect(headToHead(weeks)).toEqual({ won: 1, lost: 1, played: 3 });
  });

  it("averages only the weeks that have a value", () => {
    expect(meanOf([week(1, 4, null, 2), week(2, 4, 3, 4)], (w) => w.pointsSoFar)).toBe(3);
    expect(meanOf([], (w) => w.scout)).toBeNull();
  });

  it("expresses the Brier gain and shares as whole percentages", () => {
    expect(brierGain({ rows: 1, brier: 0.0884, brierNaive: 0.1166, calibration: [] })).toBe(24);
    expect(brierGain({ rows: 1, brier: 0.1, brierNaive: 0, calibration: [] })).toBe(0);
    expect(share(171, 198)).toBe("86%");
    expect(share(1, 0)).toBe("—");
  });
});
