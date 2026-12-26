import { describe, expect, it } from "vitest";

import { nextThreeScore } from "@/lib/fdr";

const match = (difficulty: number) => ({ opponent: "ARS", isHome: true, difficulty });

describe("nextThreeScore", () => {
  it("scores easy matches above hard ones", () => {
    expect(nextThreeScore([[match(2)], [match(3)], [match(5)]], 0)).toBe(4 + 3 + 1);
  });

  it("counts both matches of a double and nothing for a blank", () => {
    expect(nextThreeScore([[match(2), match(4)], [], [match(3)]], 0)).toBe(4 + 2 + 3);
  });

  it("covers three gameweeks from the one viewed, or as many as are left", () => {
    const run = [[match(1)], [match(2)], [match(2)], [match(2)], [match(5)]];
    expect(nextThreeScore(run, 1)).toBe(12);
    expect(nextThreeScore(run, 4)).toBe(1);
  });

  it("is zero for a club with no fixtures listed", () => {
    expect(nextThreeScore(undefined, 0)).toBe(0);
  });
});
