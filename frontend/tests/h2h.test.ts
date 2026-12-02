import { describe, expect, it } from "vitest";

import { type H2HMatch, type H2HStanding, liveMatches, rankH2H } from "@/lib/h2h";
import type { EntryScore } from "@/lib/live";

const score = (points: number): EntryScore => ({
  points,
  gross: points,
  provisionalBonus: 0,
  benchPoints: 0,
  transferCost: 0,
  played: 11,
  live: 0,
  toPlay: 0,
  captain: null,
});

const side = (entry: number, points = 0) => ({ entry, entryName: `T${entry}`, playerName: `M${entry}`, points });

const standing = (entry: number, rank: number, total: number, pointsFor: number): H2HStanding => ({
  entry,
  entryName: `T${entry}`,
  playerName: `M${entry}`,
  rank,
  lastRank: rank,
  total,
  won: 0,
  drawn: 0,
  lost: 0,
  pointsFor,
});

describe("liveMatches", () => {
  it("scores both sides live and names the leader", () => {
    const matches: H2HMatch[] = [{ id: 1, home: side(1), away: side(2), counted: false }];
    const [match] = liveMatches(matches, new Map([[1, score(40)], [2, score(52)]]));
    expect(match.home.live).toBe(40);
    expect(match.away?.live).toBe(52);
    expect(match.leader).toBe(2);
  });

  it("falls back to the published score and calls a level match a draw", () => {
    const matches: H2HMatch[] = [{ id: 1, home: side(1, 50), away: side(2), counted: false }];
    expect(liveMatches(matches, new Map([[2, score(50)]]))[0].leader).toBe("draw");
  });

  it("has no leader in a bye", () => {
    expect(liveMatches([{ id: 1, home: side(1), away: null, counted: false }], new Map())[0].leader).toBeNull();
  });
});

describe("rankH2H", () => {
  const standings = [standing(1, 1, 30, 700), standing(2, 2, 30, 650), standing(3, 3, 27, 690), standing(4, 4, 27, 600)];

  it("adds this week's result while FPL has not counted it", () => {
    const matches = liveMatches(
      [
        { id: 1, home: side(1), away: side(3), counted: false },
        { id: 2, home: side(2), away: side(4), counted: false },
      ],
      new Map([[1, score(40)], [3, score(60)], [2, score(55)], [4, score(55)]]),
    );
    const table = rankH2H(standings, matches);
    expect(table.map((row) => [row.entry, row.liveTotal, row.pending])).toEqual([
      [2, 31, "D"],
      [3, 30, "W"],
      [1, 30, "L"],
      [4, 28, "D"],
    ]);
    // 3 and 1 level on 30: 3 has scored more (690 + 60 against 700 + 40).
    expect(table[1].livePointsFor).toBe(750);
    expect(table[0].movement).toBe(1);
    expect(table[1].movement).toBe(1);
  });

  it("does not add a match that is already counted", () => {
    const matches = liveMatches(
      [{ id: 1, home: side(1), away: side(3), counted: true }],
      new Map([[1, score(40)], [3, score(60)]]),
    );
    const table = rankH2H(standings, matches);
    expect(table.find((row) => row.entry === 3)?.liveTotal).toBe(27);
    expect(table.every((row) => row.pending === null)).toBe(true);
  });
});
