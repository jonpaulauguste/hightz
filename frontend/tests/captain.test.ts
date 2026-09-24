import { describe, expect, it } from "vitest";

import { evidenceValues, outcomes, pct, recordTotals } from "@/lib/captain";
import type { CaptainEvidence, CaptainOption, CaptainWeek } from "@/lib/types";

describe("outcomes", () => {
  it("splits a week into blank, returns and haul that sum to one", () => {
    const split = outcomes({ pBlank: 0.3, pHaul: 0.2 } as CaptainOption);
    expect(split.blank + split.returns + split.haul).toBeCloseTo(1);
    expect(split.returns).toBeCloseTo(0.5);
  });

  it("never lets rounding push the parts past a whole", () => {
    const split = outcomes({ pBlank: 0.7, pHaul: 0.4 } as CaptainOption);
    expect(split.haul).toBeCloseTo(0.3);
    expect(split.returns).toBe(0);
  });
});

describe("recordTotals", () => {
  it("adds up each column, skipping weeks with no crowd pick", () => {
    const record = [
      { pickPoints: 13, crowdPoints: 13, bestPoints: 23 },
      { pickPoints: 2, crowdPoints: null, bestPoints: 15 },
    ] as CaptainWeek[];
    expect(recordTotals(record)).toEqual({ pick: 15, crowd: 13, best: 38 });
  });
});

describe("evidenceValues", () => {
  it("signs the edge with a real minus and reads the calibration ends", () => {
    const values = evidenceValues(
      {
        seasons: ["2022-23", "2025-26"],
        gameweeks: 117,
        mean: { scout: 6.96, most_owned: 6.32, top_scorer: 6.71, best: 17.95 },
        edge_over_most_owned: -0.4,
        edge_se: 0.51,
        calibration: [
          { predicted: 0.018, observed: 0.078, n: 204 },
          { predicted: 0.387, observed: 0.336, n: 146 },
        ],
      } as CaptainEvidence,
      10,
    );
    expect(values.edge).toBe("−0.40");
    expect(values.topPredicted).toBe("39%");
    expect(values.lowObserved).toBe("8%");
    expect(values.seasons).toBe("2022-23 to 2025-26");
  });
});

describe("pct", () => {
  it("rounds to whole percentages", () => {
    expect(pct(0.195)).toBe("20%");
  });
});
