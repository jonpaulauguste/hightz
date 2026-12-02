import { describe, expect, it } from "vitest";

import {
  type LiveFixture,
  type LiveSnapshot,
  type Pick,
  autoSubs,
  type Standing,
  playerState,
  rankLive,
  scorePicks,
} from "@/lib/live";
import type { Position } from "@/lib/types";

const fixture = (id: number, teamH: number, teamA: number, state: string): LiveFixture => ({
  id,
  teamH,
  teamA,
  started: state !== "upcoming",
  finished: state === "finished",
  minutes: state === "finished" ? 90 : state === "live" ? 55 : 0,
  scoreH: state === "upcoming" ? null : 1,
  scoreA: state === "upcoming" ? null : 0,
});

function snapshot(overrides: Partial<LiveSnapshot> = {}): LiveSnapshot {
  return {
    gameweek: 1,
    updatedAt: "2026-08-22T15:00:00Z",
    fixtures: [fixture(1, 1, 2, "finished"), fixture(2, 3, 4, "live"), fixture(3, 5, 6, "upcoming")],
    players: {
      "10": { minutes: 90, points: 6, bps: 30, provisionalBonus: 0 },
      "20": { minutes: 70, points: 5, bps: 28, provisionalBonus: 3 },
      "30": { minutes: 0, points: 0, bps: 0, provisionalBonus: 0 },
      "40": { minutes: 90, points: 2, bps: 12, provisionalBonus: 0 },
    },
    teams: { "10": 1, "20": 3, "30": 5, "40": 1 },
    ...overrides,
  };
}

const pick = (element: number, position: number, multiplier: number, captain = false): Pick => ({
  element,
  position,
  multiplier,
  is_captain: captain,
  is_vice_captain: false,
});

describe("playerState", () => {
  it("is finished when their club's match is over", () => {
    expect(playerState(1, snapshot().fixtures)).toBe("finished");
  });

  it("is live while their club is playing", () => {
    expect(playerState(3, snapshot().fixtures)).toBe("live");
  });

  it("is upcoming before kick-off", () => {
    expect(playerState(5, snapshot().fixtures)).toBe("upcoming");
  });

  it("counts a player whose club finished without them as finished, not still to play", () => {
    // Element 40 played no part but his club's match is over. Telling a
    // manager he has points coming would be a lie.
    expect(playerState(snapshot().teams["40"], snapshot().fixtures)).toBe("finished");
  });

  it("waits for both matches of a double gameweek", () => {
    const fixtures = [fixture(1, 1, 2, "finished"), fixture(4, 1, 7, "upcoming")];

    expect(playerState(1, fixtures)).toBe("upcoming");
  });

  it("is upcoming for an unknown team rather than throwing", () => {
    expect(playerState(undefined, snapshot().fixtures)).toBe("upcoming");
  });
});

describe("scorePicks", () => {
  it("adds provisional bonus to the live score", () => {
    const score = scorePicks([pick(10, 1, 1), pick(20, 2, 1)], snapshot());

    // 6 + (5 + 3 provisional) = 14
    expect(score.points).toBe(14);
    expect(score.provisionalBonus).toBe(3);
  });

  it("doubles the captain, provisional bonus included", () => {
    const score = scorePicks([pick(20, 1, 2, true)], snapshot());

    expect(score.points).toBe(16);
    expect(score.provisionalBonus).toBe(6);
    expect(score.captain).toEqual({ element: 20, points: 16, multiplier: 2 });
  });

  it("handles a triple captain through the multiplier alone", () => {
    expect(scorePicks([pick(10, 1, 3, true)], snapshot()).points).toBe(18);
  });

  it("keeps bench points out of the score", () => {
    const score = scorePicks([pick(10, 1, 1), pick(20, 12, 0)], snapshot());

    expect(score.points).toBe(6);
    expect(score.benchPoints).toBe(8);
  });

  it("counts a bench-boosted bench as starters, because the multiplier says so", () => {
    const score = scorePicks([pick(10, 1, 1), pick(20, 12, 1)], snapshot());

    expect(score.points).toBe(14);
    expect(score.benchPoints).toBe(0);
  });

  it("subtracts the transfer hit", () => {
    expect(scorePicks([pick(10, 1, 1)], snapshot(), 8).points).toBe(-2);
  });

  it("keeps the points before the hit, the figure FPL headlines", () => {
    const score = scorePicks([pick(10, 1, 1)], snapshot(), 8);

    expect(score.gross).toBe(6);
    expect(score.transferCost).toBe(8);
  });

  it("splits the eleven into played, playing and still to come", () => {
    const score = scorePicks([pick(10, 1, 1), pick(20, 2, 1), pick(30, 3, 1)], snapshot());

    expect(score).toMatchObject({ played: 1, live: 1, toPlay: 1 });
  });

  it("scores a player with no live entry as zero rather than failing", () => {
    const score = scorePicks([pick(999, 1, 1)], snapshot());

    expect(score.points).toBe(0);
  });
});

describe("rankLive", () => {
  const standings: Standing[] = [
    { entry: 1, entryName: "A", playerName: "a", rank: 1, lastRank: 1, total: 100, eventTotal: 0 },
    { entry: 2, entryName: "B", playerName: "b", rank: 2, lastRank: 2, total: 95, eventTotal: 0 },
  ];

  const score = (points: number) => ({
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

  it("re-orders the table on live totals", () => {
    const ranked = rankLive(standings, new Map([[1, score(10)], [2, score(40)]]));

    expect(ranked.map((row) => row.entry)).toEqual([2, 1]);
    expect(ranked[0].liveTotal).toBe(135);
  });

  it("reports how many places each manager has moved", () => {
    const ranked = rankLive(standings, new Map([[1, score(10)], [2, score(40)]]));

    expect(ranked[0].movement).toBe(1);
    expect(ranked[1].movement).toBe(-1);
  });

  it("replaces a stale published gameweek score rather than adding to it", () => {
    // FPL had already folded 30 points into the total. Adding the live score
    // on top would show this manager 30 points better off than they are.
    const stale: Standing[] = [{ ...standings[0], total: 130, eventTotal: 30 }];

    expect(rankLive(stale, new Map([[1, score(45)]]))[0].liveTotal).toBe(145);
  });

  it("leaves a manager we could not score at their published total", () => {
    const ranked = rankLive(standings, new Map());

    expect(ranked[0].liveTotal).toBe(100);
    expect(ranked[0].score).toBeNull();
  });

  it("breaks a tie on the published rank", () => {
    const ranked = rankLive(standings, new Map([[1, score(0)], [2, score(5)]]));

    expect(ranked.map((row) => row.entry)).toEqual([1, 2]);
  });
});

describe("autoSubs", () => {
  // Clubs: 1 finished, 2 finished, 3 live, 4 upcoming.
  const fixtures = [fixture(1, 1, 2, "finished"), fixture(2, 3, 5, "live"), fixture(3, 4, 6, "upcoming")];
  // A 1-3-4-3 eleven (1-11), then bench GK 12 and outfield 13, 14, 15.
  const positions: Record<string, Position> = {
    "1": "GKP", "2": "DEF", "3": "DEF", "4": "DEF", "5": "MID", "6": "MID", "7": "MID", "8": "MID",
    "9": "FWD", "10": "FWD", "11": "FWD", "12": "GKP", "13": "MID", "14": "DEF", "15": "FWD",
  };
  const played = (minutes: number, points = 2) => ({ minutes, points, bps: 0, provisionalBonus: 0 });

  function live(teams: Record<string, number>, players: LiveSnapshot["players"]): LiveSnapshot {
    const all: Record<string, number> = {};
    for (let id = 1; id <= 15; id++) all[String(id)] = teams[String(id)] ?? 1;
    return { gameweek: 1, updatedAt: "", fixtures, players, teams: all, positions };
  }
  const everyonePlayed = () => Object.fromEntries(Array.from({ length: 15 }, (_, i) => [String(i + 1), played(90)]));
  const sheet = (captain = 9, vice = 10) =>
    Array.from({ length: 15 }, (_, i) => ({
      element: i + 1,
      position: i + 1,
      multiplier: i + 1 === captain ? 2 : i < 11 ? 1 : 0,
      is_captain: i + 1 === captain,
      is_vice_captain: i + 1 === vice,
    }));
  const without = (ids: number[]) => {
    const players = everyonePlayed();
    for (const id of ids) delete players[String(id)];
    return players;
  };

  it("brings on the first bench player who played for a starter who did not", () => {
    const { picks, subs } = autoSubs(sheet(), live({}, without([5])));
    expect(subs).toEqual([{ out: 5, in: 13 }]);
    expect(picks.find((p) => p.element === 13)?.multiplier).toBe(1);
    expect(picks.find((p) => p.element === 5)?.multiplier).toBe(0);
  });

  it("waits for a bench player whose match is still to come", () => {
    // 13 plays for club 4, whose match has not kicked off: FPL would wait for him.
    expect(autoSubs(sheet(), live({ "13": 4 }, without([5, 13]))).subs).toEqual([]);
  });

  it("does not take off a starter who may still play", () => {
    expect(autoSubs(sheet(), live({ "5": 3 }, without([5]))).subs).toEqual([]);
  });

  it("skips a bench player who did not play either", () => {
    expect(autoSubs(sheet(), live({}, without([5, 13]))).subs).toEqual([{ out: 5, in: 14 }]);
  });

  it("keeps three defenders", () => {
    // Only three defenders start; a midfielder cannot replace one.
    expect(autoSubs(sheet(), live({}, without([2]))).subs).toEqual([{ out: 2, in: 14 }]);
  });

  it("replaces a goalkeeper only with the bench goalkeeper", () => {
    expect(autoSubs(sheet(), live({}, without([1]))).subs).toEqual([{ out: 1, in: 12 }]);
    expect(autoSubs(sheet(), live({}, without([1, 12]))).subs).toEqual([]);
  });

  it("gives the armband to the vice-captain when the captain did not play", () => {
    const { picks } = autoSubs(sheet(), live({}, without([9])));
    expect(picks.find((p) => p.element === 10)?.multiplier).toBe(2);
    expect(scorePicks(sheet(), live({}, without([9]))).captain?.element).toBe(10);
  });

  it("makes no substitutions on a Bench Boost, but still moves the armband", () => {
    const boosted = sheet().map((p) => ({ ...p, multiplier: p.multiplier || 1 }));
    const { picks, subs } = autoSubs(boosted, live({}, without([5, 9])), "bboost");
    expect(subs).toEqual([]);
    expect(picks.find((p) => p.element === 10)?.multiplier).toBe(2);
  });

  it("counts the substitute's points in the live score", () => {
    const score = scorePicks(sheet(), live({}, without([5])));
    // Ten starters on 2, the captain doubled, plus 13 on for 5.
    expect(score.gross).toBe(24);
    expect(score.autoSubs).toEqual([{ out: 5, in: 13 }]);
  });

  it("leaves a team alone when a player's position is unknown", () => {
    const snapshot = live({}, without([5]));
    delete snapshot.positions!["13"];
    expect(autoSubs(sheet(), snapshot).subs).toEqual([]);
  });
});
