import { describe, expect, it } from "vitest";

import { nextDeadline } from "@/components/countdown";
import { applyScores, displayGameweek } from "@/components/live-fixtures";
import { applySeasonTotals } from "@/lib/season";
import type { Fixture, Gameweek, Player } from "@/lib/types";

const player = (id: number, overrides: Partial<Player> = {}): Player =>
  ({
    id,
    code: id,
    web_name: `P${id}`,
    position: "MID",
    team: "ARS",
    team_code: 3,
    price: 5,
    selected_by_percent: 12.5,
    total_points: 200,
    goals_scored: 20,
    assists: 10,
    minutes: 3000,
    bonus: 30,
    ...overrides,
  }) as Player;

describe("applySeasonTotals", () => {
  it("replaces a player's totals with the live figures", () => {
    const [merged] = applySeasonTotals([player(1)], { "1": { total_points: 11, goals_scored: 1 } });

    expect(merged.total_points).toBe(11);
    expect(merged.goals_scored).toBe(1);
  });

  it("zeroes anyone the live data does not mention", () => {
    // The case that makes this module necessary. A pre-season export holds
    // last season's totals, so merging without zeroing would leave 570
    // players showing last May next to three showing today.
    const [merged] = applySeasonTotals([player(1)], { "2": { total_points: 11 } });

    expect(merged.total_points).toBe(0);
    expect(merged.goals_scored).toBe(0);
    expect(merged.assists).toBe(0);
  });

  it("leaves price and ownership alone, because they are not accumulated", () => {
    const [merged] = applySeasonTotals([player(1)], { "1": { total_points: 11 } });

    expect(merged.price).toBe(5);
    expect(merged.selected_by_percent).toBe(12.5);
  });

  it("leaves the export untouched when there is no live data", () => {
    const original = [player(1)];
    expect(applySeasonTotals(original, null)).toBe(original);
  });

  it("does not mutate the input", () => {
    const original = [player(1)];
    applySeasonTotals(original, { "1": { total_points: 11 } });

    expect(original[0].total_points).toBe(200);
  });
});

describe("nextDeadline", () => {
  const gameweeks = [
    { id: 1, name: "Gameweek 1", deadline_time: "2026-08-21T17:30:00Z" },
    { id: 2, name: "Gameweek 2", deadline_time: "2026-08-28T17:30:00Z" },
    { id: 3, name: "Gameweek 3", deadline_time: "2026-09-04T17:30:00Z" },
  ];

  const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

  it("counts to the first deadline before the season starts", () => {
    expect(nextDeadline(gameweeks, at("2026-08-20T12:00:00Z"))?.id).toBe(1);
  });

  it("rolls onto the following gameweek the moment one locks", () => {
    // The reported behaviour: the clock used to sit on "LIVE" once its
    // deadline passed. It should be counting to the next one instead.
    expect(nextDeadline(gameweeks, at("2026-08-21T17:30:01Z"))?.id).toBe(2);
  });

  it("treats the deadline second itself as passed", () => {
    expect(nextDeadline(gameweeks, at("2026-08-21T17:30:00Z"))?.id).toBe(2);
  });

  it("returns null once the season is over", () => {
    expect(nextDeadline(gameweeks, at("2027-06-01T00:00:00Z"))).toBeNull();
  });

  it("does not assume the list is in order", () => {
    const shuffled = [gameweeks[2], gameweeks[0], gameweeks[1]];
    expect(nextDeadline(shuffled, at("2026-08-20T12:00:00Z"))?.id).toBe(1);
  });

  it("ignores a gameweek with an unparseable deadline", () => {
    const broken = [{ id: 9, name: "Gameweek 9", deadline_time: "not a date" }, gameweeks[1]];
    expect(nextDeadline(broken, at("2026-08-20T12:00:00Z"))?.id).toBe(2);
  });
});

describe("displayGameweek", () => {
  const gameweeks = [
    { id: 1, name: "Gameweek 1", deadline_time: "2026-08-21T17:30:00Z" },
    { id: 2, name: "Gameweek 2", deadline_time: "2026-08-28T17:30:00Z" },
  ] as Gameweek[];

  it("shows the gameweek being played, not the one being counted down to", () => {
    expect(displayGameweek(gameweeks, 1)?.id).toBe(1);
  });

  it("falls back to the calendar when the live call has not answered", () => {
    expect(displayGameweek(gameweeks, null)).not.toBeNull();
  });

  it("survives a current event the static export has never heard of", () => {
    expect(displayGameweek(gameweeks, 99)).not.toBeNull();
  });

  it("returns null with no gameweeks at all", () => {
    expect(displayGameweek([], null)).toBeNull();
  });
});

describe("applyScores", () => {
  const fixtures = [
    { id: 1, event: 1, home: "ARS", away: "COV", finished: 0, team_h_score: null, team_a_score: null },
    { id: 2, event: 1, home: "LIV", away: "MCI", finished: 0, team_h_score: null, team_a_score: null },
  ] as Fixture[];

  it("puts the score into a finished match", () => {
    const [arsenal] = applyScores(fixtures, [
      { id: 1, finished: true, scoreH: 3, scoreA: 0 },
    ]);

    expect(arsenal.team_h_score).toBe(3);
    expect(arsenal.finished).toBe(1);
  });

  it("shows the score of a match still in progress", () => {
    const [arsenal] = applyScores(fixtures, [
      { id: 1, finished: false, scoreH: 1, scoreA: 0 },
    ]);

    expect(arsenal.team_h_score).toBe(1);
    expect(arsenal.finished).toBe(0);
  });

  it("leaves a match that has not kicked off without a score", () => {
    const [, liverpool] = applyScores(fixtures, [
      { id: 2, finished: false, scoreH: null, scoreA: null },
    ]);

    expect(liverpool.team_h_score).toBeNull();
  });

  it("returns the original rows when there is nothing live", () => {
    expect(applyScores(fixtures, [])).toBe(fixtures);
  });
});
