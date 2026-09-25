import { describe, expect, it } from "vitest";

import {
  bestPairs,
  canRotate,
  eligible,
  type PairQuery,
  rotates,
  type RotationPlayer,
  scorePair,
  type WeekFixture,
} from "@/lib/rotation";
import type { Position } from "@/lib/types";

const player = (
  id: number,
  team: string,
  position: Position,
  xp: number[],
  price = 4.5,
  setPieces: string[] = [],
): RotationPlayer => ({ id, name: `P${id}`, code: id, team, teamCode: null, position, price, setPieces, xp });

const week = (difficulty: number | null): WeekFixture => ({ difficulty, label: "" });

// Leeds and Brighton interleave: whenever one is hard, the other is kind.
const fixtures: Record<string, WeekFixture[]> = {
  LEE: [2, 5, 2, 4, 2].map(week),
  BHA: [4, 2, 5, 2, 3].map(week),
  // Arsenal and City share their hard weeks with Leeds.
  ARS: [2, 5, 3, 4, 2].map(week),
  MCI: [2, 2, 2, 2, null].map(week),
};

const query = (overrides: Partial<PairQuery> = {}): PairQuery => ({
  mode: "points",
  weeks: 5,
  maxPrice: 5.5,
  positions: ["GKP", "DEF", "MID", "FWD"],
  limit: 10,
  ...overrides,
});

describe("canRotate", () => {
  it("pairs keepers with keepers, defenders with defenders, and attackers across positions", () => {
    expect(canRotate(player(1, "LEE", "GKP", []), player(2, "BHA", "GKP", []))).toBe(true);
    expect(canRotate(player(1, "LEE", "GKP", []), player(2, "BHA", "DEF", []))).toBe(false);
    expect(canRotate(player(1, "LEE", "DEF", []), player(2, "BHA", "DEF", []))).toBe(true);
    expect(canRotate(player(1, "LEE", "MID", []), player(2, "BHA", "FWD", []))).toBe(true);
    expect(canRotate(player(1, "LEE", "MID", []), player(2, "BHA", "MID", []))).toBe(true);
  });

  it("never pairs a defender with an attacker: they score different ways", () => {
    expect(canRotate(player(1, "LEE", "DEF", []), player(2, "BHA", "MID", []))).toBe(false);
    expect(canRotate(player(1, "LEE", "DEF", []), player(2, "BHA", "FWD", []))).toBe(false);
  });

  it("never pairs clubmates, who share every fixture", () => {
    expect(canRotate(player(1, "LEE", "DEF", []), player(2, "LEE", "DEF", []))).toBe(false);
  });
});

describe("scorePair", () => {
  const muharemovic = player(1, "LEE", "DEF", [5, 2, 5, 3, 5]);
  const vuskovic = player(2, "BHA", "DEF", [3, 5, 2, 5, 4]);

  it("starts the better projection each week and counts what rotating adds", () => {
    const score = scorePair(muharemovic, vuskovic, fixtures, 5, "points");

    expect(score.picks).toEqual(["a", "b", "a", "b", "a"]);
    expect(score.points).toBe(25); // 5 + 5 + 5 + 5 + 5
    expect(score.gain).toBe(5); // 25 against 20 for always starting the Leeds defender
    expect(score.clashes).toBe(0);
  });

  it("in fixture mode starts the easier fixture and finds the shared hard weeks", () => {
    const arsenal = player(3, "ARS", "DEF", [4, 2, 4, 3, 4]);
    const score = scorePair(muharemovic, arsenal, fixtures, 5, "fixtures");

    expect(score.clashes).toBe(2); // weeks 2 and 4, both hard
    expect(score.meanBest).toBe(3); // the easier each week: (2 + 5 + 2 + 4 + 2) / 5
  });

  it("treats a blank as worse than the hardest fixture", () => {
    const city = player(4, "MCI", "DEF", [4, 4, 4, 4, 0]);
    const score = scorePair(muharemovic, city, fixtures, 5, "fixtures");

    expect(score.picks[4]).toBe("a"); // Leeds (2) over City's blank
  });
});

describe("bestPairs", () => {
  const pool = [
    player(1, "LEE", "DEF", [5, 2, 5, 3, 5]),
    player(2, "BHA", "DEF", [3, 5, 2, 5, 4]),
    player(3, "ARS", "DEF", [4, 2, 4, 3, 4], 6.0), // over the cap
    player(5, "BHA", "MID", [2, 6, 2, 6, 2], 5.5, ["penalties"]), // takes penalties
    player(6, "MCI", "DEF", [1, 1, 1, 1, 0]), // rarely plays
  ];

  it("leaves out expensive players and non-starters", () => {
    const pairs = bestPairs(pool, fixtures, query());
    const ids = new Set(pairs.flatMap((p) => [p.a.id, p.b.id]));

    expect(ids.has(3)).toBe(false); // over the cap
    expect(ids.has(6)).toBe(false); // rarely plays
  });

  it("finds partners for a chosen player, even one the filters would drop", () => {
    const pairs = bestPairs(pool, fixtures, query({ anchor: 3 }));

    expect(pairs.every((p) => p.a.id === 3 || p.b.id === 3)).toBe(true);
    expect(pairs.length).toBeGreaterThan(0);
  });

  it("treats a penalty taker like anyone else: benching one for a bad week is fine", () => {
    // A Leeds midfielder to rotate with the penalty-taking Brighton one.
    const withPartner = [...pool, player(7, "LEE", "MID", [5, 2, 5, 3, 5], 5.0)];
    const pairs = bestPairs(withPartner, fixtures, query());
    expect(pairs[0].a.id === 5 || pairs[0].b.id === 5).toBe(true);
  });

  it("keeps one pair per pair of clubs in fixture mode", () => {
    const clubs = [player(7, "LEE", "MID", [3, 3, 3, 3, 3]), ...pool];
    const pairs = bestPairs(clubs, fixtures, query({ mode: "fixtures" }));
    const keys = pairs.map((p) => [p.a.team, p.b.team].sort().join("|"));

    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("rotates", () => {
  it("rejects a pair where one player would start every week", () => {
    const strong = player(1, "LEE", "DEF", [6, 6, 6, 6, 6]);
    const spare = player(2, "BHA", "DEF", [3, 3, 3, 3, 3]);
    const score = scorePair(strong, spare, fixtures, 5, "points");

    expect(score.starts).toEqual({ a: 5, b: 0 });
    expect(rotates(score, 5)).toBe(false);
    expect(bestPairs([strong, spare], fixtures, query())).toEqual([]);
  });

  it("accepts a pair that shares the weeks", () => {
    const score = scorePair(player(1, "LEE", "DEF", [5, 2, 5, 3, 5]), player(2, "BHA", "DEF", [3, 5, 2, 5, 4]), fixtures, 5, "points");
    expect(score.starts).toEqual({ a: 3, b: 2 });
    expect(rotates(score, 5)).toBe(true);
  });
});

describe("eligible", () => {
  it("judges a regular starter over the chosen horizon only", () => {
    const fading = player(8, "LEE", "DEF", [4, 4, 0, 0, 0]);
    expect(eligible(fading, query({ weeks: 2 }))).toBe(true);
    expect(eligible(fading, query({ weeks: 5 }))).toBe(false);
  });
});
