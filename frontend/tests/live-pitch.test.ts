import { describe, expect, it } from "vitest";

import { armband, cardScore, pitchLines, splitSquad } from "@/lib/live-pitch";
import type { Position } from "@/lib/types";

const pick = (element: number, position: number, multiplier = position <= 11 ? 1 : 0) => ({
  element,
  position,
  multiplier,
});

/** A 4-4-2 with the reserve keeper and three outfield subs. */
const squad = Array.from({ length: 15 }, (_, i) => pick(i + 1, i + 1));

const POSITIONS: Position[] = [
  "GKP", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "FWD", "FWD",
  "GKP", "DEF", "MID", "FWD",
];
const positionOf = (element: number) => POSITIONS[element - 1];

const ids = (rows: { element: number }[]) => rows.map((row) => row.element);

describe("splitSquad", () => {
  it("benches whoever will not count", () => {
    const { starters, bench } = splitSquad(squad, null);
    expect(ids(starters)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(ids(bench)).toEqual([12, 13, 14, 15]);
  });

  it("follows a provisional auto-sub", () => {
    const subbed = squad.map((row) =>
      row.element === 6 ? { ...row, multiplier: 0 } : row.element === 14 ? { ...row, multiplier: 1 } : row,
    );
    const { starters, bench } = splitSquad(subbed, null);
    expect(ids(starters)).toContain(14);
    expect(ids(bench)).toEqual([6, 12, 13, 15]);
  });

  it("keeps the bench where the manager put it under Bench Boost", () => {
    const boosted = squad.map((row) => ({ ...row, multiplier: 1 }));
    expect(ids(splitSquad(boosted, "bboost").bench)).toEqual([12, 13, 14, 15]);
  });
});

describe("pitchLines", () => {
  const starters = squad.slice(0, 11);

  it("lines the eleven up keeper first", () => {
    expect(pitchLines(starters, positionOf).map(ids)).toEqual([[1], [2, 3, 4, 5], [6, 7, 8, 9], [10, 11]]);
  });

  it("drops no one the site has no position for", () => {
    const lines = pitchLines(starters, (element) => (element === 7 ? undefined : positionOf(element)));
    expect(lines.map(ids)).toEqual([[1], [2, 3, 4, 5], [6, 8, 9], [10, 11], [7]]);
  });

  it("leaves out an empty line", () => {
    expect(pitchLines([pick(1, 1), pick(10, 10)], positionOf).map(ids)).toEqual([[1], [10]]);
  });
});

describe("cardScore", () => {
  const row = { points: 6, multiplier: 1, minutes: 90, state: "finished" as const };

  it("counts the armband", () => {
    expect(cardScore({ ...row, multiplier: 2 })).toBe(12);
    expect(cardScore({ ...row, multiplier: 3 })).toBe(18);
  });

  it("shows a benched player's own points", () => {
    expect(cardScore({ ...row, multiplier: 0 })).toBe(6);
  });

  it("has no score for someone yet to play", () => {
    expect(cardScore({ ...row, points: 0, minutes: 0, state: "upcoming" })).toBeNull();
    expect(cardScore({ ...row, points: 0, minutes: 0, state: "live" })).toBeNull();
  });

  it("scores zero for someone whose matches ended without him", () => {
    expect(cardScore({ ...row, points: 0, minutes: 0 })).toBe(0);
  });

  it("keeps the first match's points in a double gameweek", () => {
    expect(cardScore({ ...row, points: 5, state: "upcoming" })).toBe(5);
  });

  it("shows a deduction from someone who never got on", () => {
    expect(cardScore({ ...row, points: -3, minutes: 0, state: "live" })).toBe(-3);
  });
});

describe("armband", () => {
  const row = { isCaptain: false, isViceCaptain: false, multiplier: 1 };

  it("marks the captain, the vice and a triple captain", () => {
    expect(armband({ ...row, isCaptain: true, multiplier: 2 })).toBe("C");
    expect(armband({ ...row, isViceCaptain: true })).toBe("V");
    expect(armband({ ...row, isCaptain: true, multiplier: 3 })).toBe("3");
    expect(armband(row)).toBeUndefined();
  });
});
