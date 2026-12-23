import { describe, expect, it } from "vitest";

import type { Suggestion, WeekState } from "@/lib/plan";
import { banOutlook, deadlinesInRun, recentHours, rollValue, rollVerdict } from "@/lib/transfer-outlook";

const state = (freeTransfers: number, more: Partial<WeekState> = {}) =>
  ({ freeTransfers, made: 0, chip: null, ...more }) as WeekState;
const move = (now: number, gain = 8) => ({ out: 1, in: 2, gain, net: gain, now }) as Suggestion;

describe("deadlinesInRun", () => {
  it("counts the Christmas run, and stops at two weeks", () => {
    const run = ["2026-12-26T11:00:00Z", "2026-12-29T18:00:00Z", "2027-01-01T18:30:00Z", "2027-01-05T18:00:00Z", "2027-01-16T11:00:00Z"];
    expect(deadlinesInRun(run)).toBe(4);
    expect(deadlinesInRun(run.slice(4))).toBe(1);
    expect(deadlinesInRun([])).toBe(0);
  });
});

describe("rollValue", () => {
  it("is worth more in a busy run, less with transfers banked, and nothing at the cap", () => {
    expect(rollValue(1, 4)).toBeGreaterThan(rollValue(1, 2));
    expect(rollValue(1, 2)).toBeGreaterThan(0);
    expect(rollValue(2, 4)).toBeLessThan(rollValue(1, 4));
    expect(rollValue(5, 4)).toBe(0);
    expect(rollValue(1, 4)).toBeLessThan(4); // never more than the hit it saves
  });
});

describe("rollVerdict", () => {
  it("compares the value with what waiting costs this week, not the whole gain", () => {
    expect(rollVerdict(state(1), [move(0.1)], 4)?.roll).toBe(true);
    expect(rollVerdict(state(1), [move(0.1), move(3)], 4)?.roll).toBe(false);
    expect(rollVerdict(state(1), [], 2)?.roll).toBe(true);
  });

  it("has nothing to say without a free transfer, on a chip, or tells you to use the fifth", () => {
    expect(rollVerdict(state(1, { made: 1 }), [move(0.1)], 4)).toBeNull();
    expect(rollVerdict(state(1, { chip: "wildcard" }), [move(0.1)], 4)).toBeNull();
    expect(rollVerdict(state(5), [move(0.1)], 4)?.roll).toBe(false);
  });
});

describe("recentHours", () => {
  it("counts only the last six matches, whatever order the rows are in", () => {
    const rows = [90, 90, 90, 90, 0, 59, 60, 90].map((minutes, i) => ({
      player_id: 1,
      kickoff_time: `2026-10-0${i + 1}T15:00:00Z`,
      minutes,
    }));
    expect(recentHours(rows.reverse())).toEqual({ 1: 4 });
  });
});

describe("banOutlook", () => {
  const fixture = (n: number) => ({ event: n, finished: n <= 16 ? 1 : 0, home: "ARS", away: "LIV", kickoff_time: `2026-12-${n}` });
  const fixtures = Array.from({ length: 11 }, (_, i) => fixture(i + 10));
  const season = [...Array.from({ length: 9 }, (_, i) => fixture(i + 1)), ...fixtures];
  const yellows = (player_id: number, n: number) => Array.from({ length: n }, () => ({ player_id, yellow_cards: 1 }));
  const players = [3, 4, 5, 9].map((id) => ({ id, team: "ARS" }));
  const rows = players.flatMap((p) => yellows(p.id, p.id));

  it("flags four and nine yellows, not three or five", () => {
    expect(Object.keys(banOutlook(players, rows, season, [17, 18, 19, 20]))).toEqual(["4", "9"]);
  });

  it("puts the ban in the match after the booking", () => {
    const { chance } = banOutlook(players, rows, season, [17, 18, 19, 20])[4];
    expect(chance[0]).toBe(0);
    expect(chance[1]).toBeCloseTo(0.147);
    expect(chance[2]).toBeLessThan(chance[1]);
    expect(chance[3]).toBeGreaterThan(0); // booked in the club's 19th, banned for the 20th
  });

  it("counts last week as played before FPL marks it finished", () => {
    const pending = season.map((f) => ({ ...f, finished: f.event <= 15 ? 1 : 0 }));
    expect(banOutlook(players, rows, pending, [17, 18])[4].chance[0]).toBe(0);
  });

  it("stops at the club's nineteenth match for five, but not for ten", () => {
    const played = season.map((f) => ({ ...f, finished: f.event <= 19 ? 1 : 0 }));
    expect(Object.keys(banOutlook(players, rows, played, [20]))).toEqual(["9"]);
  });
});
