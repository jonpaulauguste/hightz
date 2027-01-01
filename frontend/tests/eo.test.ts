import { describe, expect, it } from "vitest";

import {
  bandForRank,
  chanceNow,
  exposure,
  extremes,
  marginOfError,
  projectBand,
  shiftForFixture,
  templateXI,
  bandName,
  benchmarkBand,
  differentials,
  pointsAhead,
  rankGain,
  lockedGameweek,
  squadRows,
} from "@/lib/eo";
import type { Player } from "@/lib/types";
import type { EoBand, Position } from "@/lib/types";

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

  it("marks a benched player as owned, so he is not mistaken for one you lack", () => {
    const rows = exposure([{ element: 2, multiplier: 0 }], elite);
    const benched = rows.find((r) => r.id === 2);
    const missing = rows.find((r) => r.id === 1);

    expect(benched).toMatchObject({ mine: 0, owned: true, net: -40 });
    expect(missing).toMatchObject({ mine: 0, owned: false });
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

describe("templateXI", () => {
  it("starts the most-started players in a legal shape", () => {
    // 2 GK, 5 DEF, 5 MID, 3 FWD; ids 1..15 in that order.
    const classes: Position[] = ["GKP", "GKP", "DEF", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "MID", "FWD", "FWD", "FWD"];
    const squad = classes.map((_, i) => i + 1);
    const positions = new Map(classes.map((p, i) => [i + 1, p]));
    // Everyone starts 90% except the backup keeper, one defender and one forward.
    const starting = new Map(squad.map((id) => [id, [2, 7, 15].includes(id) ? 5 : 90]));

    const { starters, bench } = templateXI(squad, positions, starting);
    expect(starters).toHaveLength(11);
    // The three rarely-started players are benched; the fourth bench place is
    // whichever of the tied regulars the shape leaves over.
    expect(bench).toHaveLength(4);
    expect(bench).toEqual(expect.arrayContaining([2, 7, 15]));
    expect(starters.filter((id) => positions.get(id) === "GKP")).toEqual([1]);
  });
});

describe("projectBand", () => {
  const positions = new Map<number, Position>([
    [1, "FWD"],
    [2, "FWD"],
    [3, "FWD"],
    [4, "DEF"],
  ]);
  const sampled = band("top100k", 10_001, 100_000, [
    // João Pedro: 75% at the deadline, picked by most owners, autosubbed off.
    { id: 1, eo: 1.4, owned: 80, starting: 1.4, captain: 1.9, selected: 70, intended: 71.9, chanceAtDeadline: 75 },
    // A fit forward, as popular: started by nine owners in ten.
    { id: 2, eo: 72, owned: 70, starting: 63, captain: 9, selected: 63, intended: 72, chanceAtDeadline: 100 },
    // Out at the deadline, benched by his owners, fit now.
    { id: 3, eo: 3, owned: 60, starting: 3, captain: 0, selected: 3, intended: 3, chanceAtDeadline: 0 },
    // Fit at the deadline, ruled out since.
    { id: 4, eo: 45, owned: 50, starting: 40, captain: 5, selected: 40, intended: 45, chanceAtDeadline: 100 },
  ]);
  const now = new Map([
    [1, 75],
    [2, 100],
    [3, 100],
    [4, 0],
  ]);
  const byId = new Map(projectBand(sampled, now, positions).players.map((p) => [p.id, p]));

  it("keeps what managers chose when nothing has changed, autosubs undone", () => {
    expect(byId.get(1)?.projected).toBe(71.9);
    expect(byId.get(2)?.projected).toBe(72);
  });

  it("starts a player back from injury like similarly popular players at his position", () => {
    // Owners of the comparable forwards (both fit enough at 75%+, both owned
    // within a factor of two) picked them (70 + 63) / (80 + 70) = 89% of the time.
    expect(byId.get(3)?.projectedStarting).toBe(53.2);
  });

  it("takes a player ruled out since the deadline out of everyone's eleven", () => {
    expect(byId.get(4)?.projected).toBe(0);
  });

  it("falls back to what counted for a sample taken before choices were recorded", () => {
    const old = band("old", 1, 10, [{ id: 2, eo: 72, owned: 70, starting: 63, captain: 9 }]);
    expect(projectBand(old, new Map(), positions).players[0].projected).toBe(72);
  });

  it("feeds the comparison when asked to", () => {
    const projected = projectBand(sampled, now, positions);
    const benched = exposure([{ element: 1, multiplier: 0 }], projected, { projected: true });

    expect(benched.find((r) => r.id === 1)?.net).toBe(-71.9);
    expect(exposure([{ element: 1, multiplier: 0 }], projected).find((r) => r.id === 1)?.net).toBe(-1.4);
  });
});

describe("chanceNow", () => {
  it("treats an unflagged player as certain and a flag without a figure as out", () => {
    expect(chanceNow("a", null)).toBe(100);
    expect(chanceNow("d", 75)).toBe(75);
    expect(chanceNow("i", null)).toBe(0);
  });
});

describe("fixture changes", () => {
  const positions = new Map<number, Position>([
    [1, "MID"],
    [2, "FWD"],
    [3, "MID"],
  ]);
  const sampled = band("top10k", 1, 10_000, [
    // Groß: 77% owned, picked by 23% away at Arsenal.
    { id: 1, eo: 53, owned: 77, starting: 53, captain: 0, selected: 23, intended: 23, chanceAtDeadline: 100 },
    // Nailed, and captained by some: barely moves.
    { id: 2, eo: 180, owned: 93, starting: 93, captain: 87, selected: 93, intended: 180, chanceAtDeadline: 100 },
    // His club blanks next week.
    { id: 3, eo: 30, owned: 40, starting: 30, captain: 0, selected: 30, intended: 30, chanceAtDeadline: 100 },
  ]);
  const then = new Map<number, number | null>([
    [1, 5],
    [2, 3],
    [3, 3],
  ]);
  const next = new Map<number, number | null>([
    [1, 2],
    [2, 2],
    [3, null],
  ]);
  const byId = new Map(
    projectBand(sampled, new Map(), positions, { then, next }).players.map((p) => [p.id, p]),
  );

  it("carries his start rate to the new fixture by the estimated shift in log-odds", () => {
    const expected = 77 * shiftForFixture(23 / 77, 5, 2);
    expect(byId.get(1)?.projectedStarting).toBeCloseTo(expected, 1);
  });

  it("starts more against an easier side whenever the effect is negative", () => {
    expect(shiftForFixture(23 / 77, 5, 2, -0.4)).toBeGreaterThan(23 / 77);
    expect(shiftForFixture(23 / 77, 2, 5, -0.4)).toBeLessThan(23 / 77);
  });

  it("barely moves a player almost everyone starts anyway", () => {
    expect(Math.abs(93 * shiftForFixture(93 / 93, 3, 2, -0.4) - 93)).toBeLessThan(3);
  });

  it("gives a blank no effective ownership", () => {
    expect(byId.get(3)?.projected).toBe(0);
  });

  it("moves rates in log-odds: the same step matters most near a coin flip", () => {
    const middle = shiftForFixture(0.5, 4, 2, -0.4) - 0.5;
    const edge = shiftForFixture(0.95, 4, 2, -0.4) - 0.95;
    expect(middle).toBeGreaterThan(edge);
  });
});

describe("differentials", () => {
  const bands = [
    { key: "top10k", first: 1, last: 10_000 },
    { key: "top100k", first: 10_001, last: 100_000 },
    { key: "top1m", first: 100_001, last: 1_000_000 },
    { key: "rest", first: 1_000_001, last: 11_000_000 },
  ];

  it("benchmarks against the band above yours", () => {
    expect(benchmarkBand(1, bands)?.key).toBe("top10k");
    expect(benchmarkBand(10_000, bands)?.key).toBe("top10k");
    expect(benchmarkBand(10_001, bands)?.key).toBe("top10k");
    expect(benchmarkBand(15_000, bands)?.key).toBe("top10k");
    expect(benchmarkBand(250_000, bands)?.key).toBe("top100k");
    expect(benchmarkBand(5_000_000, bands)?.key).toBe("top1m");
    expect(benchmarkBand(99_000_000, bands)?.key).toBe("top1m"); // off the end: the last band's neighbour
    expect(benchmarkBand(null, bands)?.key).toBe("top10k");
    expect(benchmarkBand(0, bands)?.key).toBe("top10k");
  });

  it("scores a player by what he gains you on the band", () => {
    expect(rankGain(5, 10)).toBeCloseTo(4.5);
    expect(rankGain(5, 0)).toBe(5);
    expect(rankGain(5, 150)).toBeCloseTo(-2.5);
  });

  const player = (id: number, proj: number[], status = "a", chance: number | null = null) =>
    ({ id, proj, status, chance_of_playing_next_round: chance }) as unknown as Player;

  it("lists low-EO players by rank gain, without the injured", () => {
    const players = [
      player(1, [6, 6]), // 12 xP, 50% EO: too owned
      player(2, [5, 5]), // 10 xP, 8% EO -> 9.2
      player(3, [4, 4]), // 8 xP, 0% EO -> 8
      player(4, [9, 9], "d", 25), // ruled out
      player(5, [0, 0]), // nothing projected
    ];
    const rows = differentials(players, { 1: 50, 2: 8 }, { 2: 3 }, { weeks: 2, threshold: 10 });

    expect(rows.map((r) => r.id)).toEqual([2, 3]);
    expect(rows[0]).toMatchObject({ xp: 10, eo: 8, eoMine: 3, rising: true });
    expect(rows[0].gain).toBeCloseTo(9.2);
    expect(rows[1].rising).toBe(false);
    expect(pointsAhead(player(9, [1, 2, 3]), 2)).toBe(3);
  });
});

describe("differentials sort", () => {
  it("can rank by projected points instead of gain", () => {
    const players = [
      { id: 1, position: "FWD", status: "a", chance_of_playing_next_round: null, proj: [8] },
      { id: 2, position: "FWD", status: "a", chance_of_playing_next_round: null, proj: [5] },
    ] as unknown as Player[];
    const eo = { 1: 60, 2: 0 };
    expect(differentials(players, eo, {}, { weeks: 1, threshold: 100 }).map((r) => r.id)).toEqual([2, 1]);
    expect(differentials(players, eo, {}, { weeks: 1, threshold: 100, sort: "xp" }).map((r) => r.id)).toEqual([1, 2]);
  });
});

describe("bandName", () => {
  it("reads mid-sentence", () => {
    expect(bandName("Top 10k")).toBe("top 10k band");
    expect(bandName("10k to 100k")).toBe("10k to 100k band");
  });
});

describe("lockedGameweek", () => {
  const weeks = [
    { id: 18, deadline_time: "2026-12-29T18:00:00Z" },
    { id: 19, deadline_time: "2027-01-01T18:30:00Z" },
    { id: 20, deadline_time: "2027-01-05T18:00:00Z" },
  ];
  const at = (iso: string) => lockedGameweek(weeks, Date.parse(iso))?.id ?? null;

  it("is the latest gameweek whose deadline has passed", () => {
    expect(at("2027-01-01T19:30:00Z")).toBe(19);
    expect(at("2027-01-01T18:29:59Z")).toBe(18);
  });

  it("locks at the deadline itself", () => {
    expect(at("2027-01-01T18:30:00Z")).toBe(19);
  });

  it("is nothing before the first deadline", () => {
    expect(at("2026-08-01T00:00:00Z")).toBeNull();
    expect(lockedGameweek([], Date.now())).toBeNull();
  });

  it("does not depend on the order the gameweeks arrive in", () => {
    expect(lockedGameweek([...weeks].reverse(), Date.parse("2027-02-01T00:00:00Z"))?.id).toBe(20);
  });
});

describe("squadRows", () => {
  const elite = band("top10k", 1, 10_000, [
    { id: 1, eo: 180, owned: 95, starting: 95, captain: 85, projected: 150 },
    { id: 2, eo: 40, owned: 60, starting: 40, captain: 0 },
    { id: 9, eo: 70, owned: 70, starting: 70, captain: 0 },
  ]);
  const positions = new Map<number, Position>([
    [1, "FWD"],
    [2, "DEF"],
    [3, "GKP"],
    [4, "MID"],
    [5, "GKP"],
  ]);
  // Deliberately not in position order, with two on the bench.
  const picks = [
    { element: 1, multiplier: 2 },
    { element: 4, multiplier: 1 },
    { element: 3, multiplier: 1 },
    { element: 2, multiplier: 1 },
    { element: 5, multiplier: 0 },
    { element: 6, multiplier: 0 },
  ];

  it("lists your eleven from goalkeeper to forwards", () => {
    expect(squadRows(picks, elite, positions).starters.map((r) => r.id)).toEqual([3, 2, 4, 1]);
  });

  it("keeps the bench in the order you set it", () => {
    expect(squadRows(picks, elite, positions).bench.map((r) => r.id)).toEqual([5, 6]);
  });

  it("gives ownership, EO and your net for each player", () => {
    const captain = squadRows(picks, elite, positions).starters.find((r) => r.id === 1)!;
    expect(captain).toMatchObject({ ownedShare: 95, eo: 180, mine: 200, net: 20 });
  });

  it("marks a player too little owned to be sampled", () => {
    const keeper = squadRows(picks, elite, positions).starters.find((r) => r.id === 3)!;
    expect(keeper).toMatchObject({ ownedShare: null, eo: 0, net: 100 });
  });

  it("does not list players you do not have", () => {
    const { starters, bench } = squadRows(picks, elite, positions);
    expect([...starters, ...bench].map((r) => r.id)).not.toContain(9);
  });

  it("uses projected EO when asked", () => {
    const rows = squadRows(picks, elite, positions, { projected: true }).starters;
    expect(rows.find((r) => r.id === 1)).toMatchObject({ eo: 150, net: 50 });
  });

  it("puts all fifteen in the eleven on a Bench Boost", () => {
    const boosted = picks.map((p) => ({ ...p, multiplier: Math.max(p.multiplier, 1) }));
    expect(squadRows(boosted, elite, positions).bench).toEqual([]);
  });
});
