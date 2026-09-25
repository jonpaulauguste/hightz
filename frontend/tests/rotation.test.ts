import { describe, expect, it } from "vitest";

import {
  bestClubPairs,
  rotates,
  type RotationPlayer,
  scoreClubPair,
  suggestions,
  type WeekFixture,
} from "@/lib/rotation";
import type { Position } from "@/lib/types";

const week = (difficulty: number | null, cleanSheets = 0.3, goals = 1.4): WeekFixture => ({
  difficulty,
  label: "",
  cleanSheets: difficulty === null ? 0 : cleanSheets,
  goals: difficulty === null ? 0 : goals,
});

// Leeds and Brighton interleave: whenever one is hard, the other is kind.
// Arsenal share Leeds' hard weeks; City blank in week 5; Everton are kind
// every week, so nobody would ever start their partner.
const fixtures: Record<string, WeekFixture[]> = {
  LEE: [week(2, 0.4, 1.8), week(5, 0.1, 0.8), week(2, 0.4, 1.7), week(4, 0.2, 1.0), week(2, 0.4, 1.9)],
  BHA: [week(4, 0.2, 1.1), week(2, 0.4, 1.8), week(5, 0.1, 0.9), week(2, 0.4, 1.7), week(3, 0.3, 1.4)],
  ARS: [week(2), week(5), week(3), week(4), week(2)],
  MCI: [week(2), week(2), week(2), week(2), week(null)],
  EVE: [week(2, 0.5, 2.0), week(2, 0.5, 2.0), week(2, 0.5, 2.0), week(2, 0.5, 2.0), week(2, 0.5, 2.0)],
};

describe("scoreClubPair", () => {
  it("starts the easier fixture each week and counts what each club covers", () => {
    const score = scoreClubPair("LEE", "BHA", fixtures, 5, "fixtures");

    expect(score.picks).toEqual(["a", "b", "a", "b", "a"]);
    expect(score.hard).toEqual({ a: 2, b: 2 }); // two bad weeks each on their own...
    expect(score.clashes).toBe(0); // ...none together
    expect(score.meanDifficulty).toBe(2);
  });

  it("finds the weeks two clubs are both hard", () => {
    expect(scoreClubPair("LEE", "ARS", fixtures, 5, "fixtures").clashes).toBe(2);
  });

  it("treats a blank as worse than the hardest fixture", () => {
    expect(scoreClubPair("LEE", "MCI", fixtures, 5, "fixtures").picks[4]).toBe("a");
  });

  it("by clean sheets, starts the likelier clean sheet and compares with the better club alone", () => {
    const score = scoreClubPair("LEE", "BHA", fixtures, 5, "cleanSheets");

    expect(score.cleanSheets).toBe(0.4);
    expect(score.alone.cleanSheets).toBe(0.3); // Leeds on their own: (0.4 + 0.1 + 0.4 + 0.2 + 0.4) / 5
  });

  it("by goals, starts the likelier scorer", () => {
    expect(scoreClubPair("LEE", "BHA", fixtures, 5, "goals").picks).toEqual(["a", "b", "a", "b", "a"]);
  });
});

describe("bestClubPairs", () => {
  const clubs = Object.keys(fixtures);

  it("ranks by fewest clashes, and only real rotations", () => {
    const pairs = bestClubPairs(clubs, fixtures, { measure: "fixtures", weeks: 5, limit: 10 });

    expect([pairs[0].a, pairs[0].b].sort()).toEqual(["BHA", "LEE"]);
    // Everton are kinder than anyone every week: their partner never starts.
    expect(pairs.some((p) => p.a === "EVE" || p.b === "EVE")).toBe(false);
    expect(pairs.every((p) => rotates(p, 5))).toBe(true);
  });

  it("can be limited to pairs including one club", () => {
    const pairs = bestClubPairs(clubs, fixtures, { measure: "fixtures", weeks: 5, club: "ARS", limit: 10 });
    expect(pairs.every((p) => p.a === "ARS" || p.b === "ARS")).toBe(true);
  });
});

describe("suggestions", () => {
  const player = (id: number, team: string, position: Position, price: number, xp: number[]): RotationPlayer => ({
    id,
    name: `P${id}`,
    code: id,
    team,
    position,
    price,
    setPieces: [],
    xp,
  });
  const squad = [
    player(1, "LEE", "DEF", 5.0, [4, 4, 4, 4, 4]),
    player(2, "LEE", "DEF", 4.5, [3, 3, 3, 3, 3]),
    player(3, "LEE", "DEF", 6.0, [5, 5, 5, 5, 5]), // over the cap
    player(4, "LEE", "DEF", 4.0, [1, 1, 1, 1, 1]), // rarely plays
    player(5, "LEE", "MID", 5.5, [4, 4, 4, 4, 4]),
    player(6, "LEE", "FWD", 5.5, [3, 3, 3, 3, 3]),
  ];

  it("lists regular starters under the cap, best projected first", () => {
    const ids = suggestions(squad, "LEE", "defenders", { maxPrice: 5.5, weeks: 5, limit: 5 }).map((p) => p.id);
    expect(ids).toEqual([1, 2]);
  });

  it("groups midfielders and forwards together", () => {
    const ids = suggestions(squad, "LEE", "attackers", { maxPrice: 6, weeks: 5, limit: 5 }).map((p) => p.id);
    expect(ids).toEqual([5, 6]);
  });
});
