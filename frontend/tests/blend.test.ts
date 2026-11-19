import { describe, expect, it } from "vitest";

import {
  BLEND_MINUTES,
  blendedRate,
  evidenceMinutes,
  hasLeft,
  LAST_SEASON_FADES_BY,
  lastSeasonWeight,
} from "@/lib/blend";
import type { Player } from "@/lib/types";

const player = (fields: Partial<Player>) => fields as Player;

describe("last season fades on the calendar", () => {
  it("counts in full before a ball is kicked and not at all by mid-season", () => {
    expect(lastSeasonWeight(0)).toBe(1);
    expect(lastSeasonWeight(LAST_SEASON_FADES_BY)).toBe(0);
    expect(lastSeasonWeight(38)).toBe(0);
  });

  it("is about half way gone in week 11", () => {
    expect(lastSeasonWeight(10)).toBeCloseTo(0.47, 2);
  });

  it("shrinks a departed regular's evidence minutes as the season goes on", () => {
    // Last season's regular, no minutes this season: 2,833 minutes last year.
    const gone = { minutes: 0, last_minutes: 2833 };
    expect(evidenceMinutes(player({ ...gone, last_weight: 1 }))).toBeCloseTo(2125, 0);
    // In week 11 that is about half: roughly 1,000 rather than 2,125.
    expect(evidenceMinutes(player({ ...gone, last_weight: lastSeasonWeight(10) }))).toBeCloseTo(1006, 0);
    expect(evidenceMinutes(player({ ...gone, last_weight: 0 }))).toBe(0);
  });
});

describe("blendedRate", () => {
  it("behaves as before in August (weight 1)", () => {
    const rate = blendedRate(1, 90, 10, 900);
    const weight = 90 / (90 + BLEND_MINUTES);
    expect(rate).toBeCloseTo(weight * 1 + (1 - weight) * 1, 6);
    expect(blendedRate(2, 90, 10, 900, 1)).toBeCloseTo(
      (90 / (90 + BLEND_MINUTES)) * 2 + (1 - 90 / (90 + BLEND_MINUTES)) * 1,
      6,
    );
  });

  it("leans further on this season as last season fades", () => {
    // 0.4 per 90 this season against 1.0 per 90 last season.
    const august = blendedRate(2, 450, 10, 900, 1);
    const november = blendedRate(2, 450, 10, 900, 0.5);
    expect(november).toBeLessThan(august);
    expect(november).toBeGreaterThan(0.4);
  });

  it("ignores last season entirely once it has faded", () => {
    expect(blendedRate(2, 450, 10, 900, 0)).toBeCloseTo(0.4, 6);
    expect(blendedRate(0, 0, 10, 900, 0)).toBe(0);
  });
});

describe("hasLeft", () => {
  it("flags players FPL marks unavailable", () => {
    expect(hasLeft({ status: "u" })).toBe(true);
    expect(hasLeft({ status: "a" })).toBe(false);
    expect(hasLeft({ status: "i" })).toBe(false);
  });
});
