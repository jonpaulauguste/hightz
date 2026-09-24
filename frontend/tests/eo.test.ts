import { describe, expect, it } from "vitest";

import { bandForRank, exposure, extremes, marginOfError } from "@/lib/eo";
import type { EoBand } from "@/lib/types";

const band = (key: string, first: number, last: number, players: EoBand["players"] = []): EoBand =>
  ({ key, label: key, first, last, sampled: 1000, chips: {}, template: [], players }) as EoBand;

const bands = [band("top10k", 1, 10_000), band("top100k", 10_001, 100_000), band("rest", 100_001, 11_000_000)];

describe("bandForRank", () => {
  it("finds the band a rank sits in, edges included", () => {
    expect(bandForRank(1, bands)?.key).toBe("top10k");
    expect(bandForRank(10_000, bands)?.key).toBe("top10k");
    expect(bandForRank(10_001, bands)?.key).toBe("top100k");
  });

  it("puts anyone past the end in the lowest band", () => {
    expect(bandForRank(99_000_000, bands)?.key).toBe("rest");
  });
});

describe("marginOfError", () => {
  it("is about three points either way for a sample of a thousand", () => {
    expect(marginOfError(1000)).toBeCloseTo(3.1, 1);
  });
});

describe("exposure", () => {
  const elite = band("top10k", 1, 10_000, [
    { id: 1, eo: 180, owned: 95, starting: 95, captain: 85 },
    { id: 2, eo: 40, owned: 40, starting: 40, captain: 0 },
  ]);

  it("nets your multiplier against the band's EO", () => {
    const rows = exposure(
      [
        { element: 1, multiplier: 2 },
        { element: 3, multiplier: 1 },
      ],
      elite,
    );
    const byId = new Map(rows.map((r) => [r.id, r]));

    expect(byId.get(1)?.net).toBe(20); // captained: 200 - 180
    expect(byId.get(2)?.net).toBe(-40); // theirs, not yours
    expect(byId.get(3)?.net).toBe(100); // yours, not theirs
  });

  it("sorts threats and differentials by size", () => {
    const { threats, differentials } = extremes(
      exposure([{ element: 3, multiplier: 1 }], elite),
      5,
    );
    expect(threats.map((t) => t.id)).toEqual([1, 2]);
    expect(differentials.map((d) => d.id)).toEqual([3]);
  });
});
