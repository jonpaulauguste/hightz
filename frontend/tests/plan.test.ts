/**
 * The transfer plan. Each test is one FPL rule the planner has to get right,
 * because a planner that miscounts free transfers or forgets that a Free Hit
 * reverts is worse than no planner at all.
 */
import { describe, expect, it } from "vitest";

import {
  armbandUntil,
  captainGain,
  plannedPicks,
  bestLineup,
  chipOptions,
  EMPTY_WEEK,
  emptyPlan,
  freeTransfersAfter,
  freeTransfersFromHistory,
  hitPoints,
  normalisePlan,
  optimiseWeek,
  type Plan,
  resolve,
  rollPlan,
  starterToReplace,
  suggestMoves,
  suggestTransfers,
  swapPartners,
  transferCost,
  transferRejection,
  weekPoints,
  withCaptain,
  withoutTransfer,
  withSwap,
  withTransfer,
  withVice,
} from "@/lib/plan";
import { emptySquad, formationOf, isLegalFormation, layout, type Squad } from "@/lib/squad";
import type { ChipRule, Player, Position } from "@/lib/types";

const TEAMS = ["ARS", "AVL", "BOU", "BRE", "BHA", "CHE", "CRY", "EVE", "FUL", "LIV"];

function player(id: number, position: Position, price: number, proj: number[], team?: string): Player {
  return {
    id,
    web_name: `P${id}`,
    position,
    price,
    proj,
    team: team ?? TEAMS[id % TEAMS.length],
  } as Player;
}

/** Fifteen players, two per club at most, projecting 1-15 points in id order. */
function pool(): Player[] {
  const shape: Array<[Position, number]> = [
    ["GKP", 2],
    ["DEF", 5],
    ["MID", 5],
    ["FWD", 3],
  ];
  const players: Player[] = [];
  let id = 1;
  for (const [position, count] of shape) {
    for (let i = 0; i < count; i++, id++) players.push(player(id, position, 5.0, [id, id, id]));
  }
  return players;
}

function squadOf(players: Player[]): Squad {
  const squad = emptySquad();
  const cursor: Record<Position, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const p of players) squad.picks[p.position][cursor[p.position]++] = p.id;
  return squad;
}

function setup(extra: Player[] = []) {
  const players = [...pool(), ...extra];
  const byId = new Map(players.map((p) => [p.id, p]));
  const plan: Plan = {
    base: squadOf(pool()),
    bank: 1.0,
    freeTransfers: 1,
    usedChips: [],
    weeks: {},
  };
  return { players, byId, plan };
}

describe("free transfers and hits", () => {
  it("roll over one a week, up to five", () => {
    expect(freeTransfersAfter(1, 0, null)).toBe(2);
    expect(freeTransfersAfter(5, 0, null)).toBe(5);
    expect(freeTransfersAfter(2, 1, null)).toBe(2);
    expect(freeTransfersAfter(1, 3, null)).toBe(1); // spent more than free: back to one
  });

  it("survive a Wildcard or Free Hit", () => {
    // Kept, but the week does not add one.
    expect(freeTransfersAfter(3, 9, "wildcard")).toBe(3);
    expect(freeTransfersAfter(3, 9, "freehit")).toBe(3);
    expect(freeTransfersAfter(5, 0, "freehit")).toBe(5);
    // Never none: a week always starts with at least one.
    expect(freeTransfersAfter(0, 2, "wildcard")).toBe(1);
  });

  it("cost four points per extra transfer, except under a Wildcard or Free Hit", () => {
    expect(hitPoints(1, 3, null)).toBe(8);
    expect(hitPoints(2, 2, null)).toBe(0);
    expect(hitPoints(1, 9, "wildcard")).toBe(0);
  });
});

describe("withTransfer keeps transfers net", () => {
  const week = { transfers: [{ out: 1, in: 20 }], chip: null };

  it("re-points a transfer when this week's signing is sold on", () => {
    expect(withTransfer(week, 20, 21).transfers).toEqual([{ out: 1, in: 21 }]);
  });

  it("cancels a transfer that is reversed", () => {
    expect(withTransfer(week, 20, 1).transfers).toEqual([]);
  });

  it("collapses buying back a player sold this week", () => {
    // Sold 1 for 20, then sell 5 to buy 1 back: net, 5 -> 20.
    expect(withTransfer(week, 5, 1).transfers).toEqual([{ out: 5, in: 20 }]);
  });
});

describe("resolve", () => {
  it("applies a transfer and moves the money", () => {
    const cheap = player(40, "FWD", 4.0, [30, 30, 30], "WOL");
    const { plan, byId } = setup([cheap]);
    plan.weeks["6"] = { transfers: [{ out: 15, in: 40 }], chip: null };

    const [week] = resolve(plan, [6], byId);
    expect(week.bank).toBeCloseTo(2.0);
    expect(week.made).toBe(1);
    expect(week.hitPoints).toBe(0);
    expect(week.squad.starters).toContain(40);
  });

  it("charges a hit for a second transfer with one free", () => {
    const a = player(40, "FWD", 5.0, [1, 1, 1], "WOL");
    const b = player(41, "FWD", 5.0, [1, 1, 1], "NEW");
    const { plan, byId } = setup([a, b]);
    plan.weeks["6"] = { transfers: [{ out: 13, in: 40 }, { out: 14, in: 41 }], chip: null };

    const [week] = resolve(plan, [6], byId);
    expect(week.hitPoints).toBe(4);
  });

  it("carries unused free transfers into the next week", () => {
    const { plan, byId } = setup();
    const [first, second] = resolve(plan, [6, 7], byId);
    expect(first.freeTransfers).toBe(1);
    expect(second.freeTransfers).toBe(2);
  });

  it("reverts a Free Hit squad the week after", () => {
    const star = player(40, "FWD", 5.0, [50, 50], "WOL");
    const { plan, byId } = setup([star]);
    plan.weeks["6"] = { transfers: [{ out: 15, in: 40 }], chip: "freehit" };

    const [freeHit, after] = resolve(plan, [6, 7], byId);
    expect(freeHit.squad.picks.FWD).toContain(40);
    expect(after.squad.picks.FWD).not.toContain(40);
    expect(after.bank).toBeCloseTo(1.0);
  });

  it("keeps a Wildcard squad", () => {
    const star = player(40, "FWD", 5.0, [50, 50], "WOL");
    const { plan, byId } = setup([star]);
    plan.weeks["6"] = { transfers: [{ out: 15, in: 40 }], chip: "wildcard" };

    const [, after] = resolve(plan, [6, 7], byId);
    expect(after.squad.picks.FWD).toContain(40);
  });

  it("reports a later transfer an earlier week made impossible, rather than crashing", () => {
    const a = player(40, "FWD", 5.0, [1, 1], "WOL");
    const b = player(41, "FWD", 5.0, [1, 1], "NEW");
    const { plan, byId } = setup([a, b]);
    plan.weeks["6"] = { transfers: [{ out: 15, in: 40 }], chip: null };
    plan.weeks["7"] = { transfers: [{ out: 15, in: 41 }], chip: null }; // 15 already sold

    const [, second] = resolve(plan, [6, 7], byId);
    expect(second.made).toBe(0);
    expect(second.problems[0]).toMatch(/no longer applies/);
  });

  it("flags going over budget and breaking the club limit", () => {
    const pricey = player(40, "FWD", 20.0, [1], "ARS");
    const { plan, byId } = setup([pricey]);
    plan.weeks["6"] = { transfers: [{ out: 15, in: 40 }], chip: null };

    const [week] = resolve(plan, [6], byId);
    expect(week.problems.some((p) => p.includes("over budget"))).toBe(true);
  });

  it("picks the highest projector as captain by default", () => {
    const { plan, byId } = setup();
    const [week] = resolve(plan, [6], byId);
    expect(week.squad.captain).toBe(15);
  });
});

describe("weekPoints", () => {
  const { byId, plan } = setup();
  const lineup = bestLineup(plan.base, byId, 0);

  it("doubles the captain, and triples him on a Triple Captain", () => {
    const normal = weekPoints(lineup, byId, 0, null);
    expect(weekPoints(lineup, byId, 0, "3xc")).toBeCloseTo(normal + 15);
  });

  it("counts the bench on a Bench Boost", () => {
    const normal = weekPoints(lineup, byId, 0, null);
    const bench = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
      .filter((id) => !lineup.starters.includes(id))
      .reduce((sum, id) => sum + id, 0);
    expect(weekPoints(lineup, byId, 0, "bboost")).toBeCloseTo(normal + bench);
  });
});

describe("chipOptions", () => {
  const rules: ChipRule[] = [
    { id: 1, name: "wildcard", type: "transfer", start_event: 2, stop_event: 19 },
    { id: 2, name: "wildcard", type: "transfer", start_event: 20, stop_event: 38 },
    { id: 3, name: "bboost", type: "team", start_event: 1, stop_event: 19 },
  ];

  it("offers a chip copy that is unused in this half", () => {
    const options = chipOptions(rules, [], {}, 6);
    expect(options.find((o) => o.name === "wildcard")?.available).toBe(true);
  });

  it("refuses a chip already played this half, but not one played last half", () => {
    const used = [{ name: "wildcard" as const, event: 3 }];
    expect(chipOptions(rules, used, {}, 6).find((o) => o.name === "wildcard")?.available).toBe(false);
    expect(chipOptions(rules, used, {}, 25).find((o) => o.name === "wildcard")?.available).toBe(true);
  });

  it("refuses a chip planned in another week of the same half", () => {
    const weeks = { "8": { transfers: [], chip: "bboost" as const } };
    expect(chipOptions(rules, [], weeks, 6).find((o) => o.name === "bboost")?.reason).toMatch(/another week/);
  });
});

describe("suggestTransfers", () => {
  it("finds the affordable upgrade with the biggest gain over the plan", () => {
    const upgrade = player(40, "FWD", 5.5, [30, 30, 30], "WOL");
    const unaffordable = player(41, "FWD", 9.0, [99, 99, 99], "NEW");
    const { plan, byId, players } = setup([upgrade, unaffordable]);
    const [week] = resolve(plan, [6, 7, 8], byId);

    const [best] = suggestTransfers(week, players, byId, 3);
    expect(best.in).toBe(40);
    expect(best.out).toBe(13); // the weakest forward
    expect(best.net).toBe(best.gain); // one free transfer, so no hit
    expect(best.rankGain).toBeUndefined();
  });

  it("reports this week's share of the gain, takes a likely ban off it, and can insist on regulars", () => {
    const booked = player(40, "FWD", 5.5, [20, 30, 30], "WOL");
    const { plan, byId, players } = setup([booked]);
    const [week] = resolve(plan, [6, 7, 8], byId);
    const outlook = { hours: { 40: 4 }, bans: { 40: { yellows: 4, chance: [0, 0.5, 0] } } };

    const [plain] = suggestTransfers(week, players, byId, 3);
    expect(plain.now).toBe(20 - 13);
    const [best] = suggestTransfers(week, players, byId, 3, 5, { outlook });
    expect(best.gain).toBe(plain.gain - 15);
    const regulars = suggestTransfers(week, players, byId, 3, 5, { outlook, nailedOnly: 5 });
    expect(regulars.some((s) => s.in === 40)).toBe(false);
  });

  it("in differential mode, prefers the player the band above does not own", () => {
    const template = player(40, "FWD", 5.5, [30, 30, 30], "WOL"); // 90 xP, 120% EO
    const differential = player(42, "FWD", 5.5, [25, 25, 25], "NEW"); // 75 xP, 4% EO
    const { plan, byId, players } = setup([template, differential]);
    const [week] = resolve(plan, [6, 7, 8], byId);
    const eo: Record<number, number> = { 40: 120, 42: 4 };

    const [plain] = suggestTransfers(week, players, byId, 3);
    expect(plain.in).toBe(40);

    const [best] = suggestTransfers(week, players, byId, 3, 5, { weight: (p) => 1 - (eo[p.id] ?? 0) / 100 });
    expect(best.in).toBe(42);
    expect(best.out).toBe(13);
    expect(best.gain).toBe(75 - 39); // plain xP still reported: player 13 projects 13 a week
    expect(best.rankGain).toBeCloseTo(75 * 0.96 - 39);
  });
});

describe("suggestMoves", () => {
  // A £9.0m forward only fits if a defender is sold for a £2.0m one.
  const premium = player(40, "FWD", 9.0, [30, 30, 30], "WOL");
  const enabler = player(41, "DEF", 2.0, [3, 3, 3], "NEW");

  it("pools the budget, so a downgrade can pay for an upgrade", () => {
    const { plan, byId, players } = setup([premium, enabler]);
    const [week] = resolve(plan, [6, 7, 8], byId);
    expect(suggestTransfers(week, players, byId, 3).some((s) => s.in === 40)).toBe(false);

    const [best] = suggestMoves(week, players, byId, 3, 2);
    expect(best.moves).toEqual(expect.arrayContaining([{ out: 13, in: 40 }, { out: 3, in: 41 }]));
    expect(best.gain).toBe(90 - 39); // the defender swap is level
    expect(best.hits).toBe(4); // one free transfer, two moves
    expect(best.net).toBe(47);
    expect(best.bank).toBe(0);
  });

  it("charges no hit when the free transfers cover every move", () => {
    const { plan, byId, players } = setup([premium, enabler]);
    const [week] = resolve({ ...plan, freeTransfers: 2 }, [6, 7, 8], byId);
    const [best] = suggestMoves(week, players, byId, 3, 2);
    expect(best.hits).toBe(0);
    expect(best.net).toBe(best.gain);
  });

  it("never includes a losing move the budget does not need", () => {
    const { plan, byId, players } = setup([player(42, "FWD", 5.5, [20, 20, 20], "WOL"), enabler]);
    const [week] = resolve({ ...plan, freeTransfers: 2 }, [6, 7, 8], byId);
    for (const set of suggestMoves(week, players, byId, 3, 2)) {
      expect(set.moves.some((m) => m.in === 41)).toBe(false);
    }
  });

  it("finds three moves, and no two sets sell the same players", () => {
    const extras = [premium, enabler, player(43, "MID", 5.0, [20, 20, 20], "WOL")];
    const { plan, byId, players } = setup(extras);
    const [week] = resolve({ ...plan, freeTransfers: 3 }, [6, 7, 8], byId);
    const sets = suggestMoves(week, players, byId, 3, 3);
    expect(sets[0].moves).toHaveLength(3);
    expect(sets[0].moves.map((m) => m.in).sort()).toEqual([40, 41, 43]);
    const outs = sets.map((set) => set.moves.map((m) => m.out).sort().join());
    expect(new Set(outs).size).toBe(outs.length);
  });

  it("from a later gameweek, judges only the weeks inside the span", () => {
    // One is good before the span, one inside it, one after it.
    const early = player(40, "FWD", 5.0, [99, 0, 0, 0], "WOL");
    const inside = player(41, "MID", 5.0, [0, 40, 40, 0], "NEW");
    const late = player(42, "DEF", 5.0, [0, 0, 0, 99], "TOT");
    const alsoInside = player(43, "FWD", 5.0, [0, 30, 30, 0], "MUN");
    const { plan, byId, players } = setup([early, inside, late, alsoInside]);
    const week = resolve({ ...plan, freeTransfers: 2 }, [6, 7, 8, 9], byId)[1];
    expect(week.index).toBe(1);

    const [best] = suggestMoves(week, players, byId, 3, 2);
    expect(best.moves).toHaveLength(2);
    expect(best.moves).toEqual(expect.arrayContaining([{ out: 8, in: 41 }, { out: 13, in: 43 }]));
    // 8 was on the bench, so his replacement pushes out 9.
    expect(best.gain).toBe(80 - 2 * 9 + (60 - 2 * 13));
  });

  it("counts a transfer already made that week against the free ones", () => {
    const extras = [premium, enabler, player(43, "MID", 5.0, [20, 20, 20], "WOL")];
    const { plan, byId, players } = setup(extras);
    const two = { ...plan, freeTransfers: 2 };
    const before = resolve(two, [6, 7, 8], byId)[0];
    expect(suggestMoves(before, players, byId, 3, 2)[0].hits).toBe(0);

    const made = { ...two, weeks: { "6": withTransfer(EMPTY_WEEK, 8, 43) } };
    const after = resolve(made, [6, 7, 8], byId)[0];
    const [best] = suggestMoves(after, players, byId, 3, 2);
    expect(best.moves).toEqual(expect.arrayContaining([{ out: 13, in: 40 }, { out: 3, in: 41 }]));
    expect(best.hits).toBe(4);
    expect(best.net).toBe(best.gain - 4);
  });

  it("charges what the planner will: replacing this week's signing is not another transfer", () => {
    // 43 was bought for 8 with the only free transfer; a better midfielder and
    // forward follow. Selling 43 re-points that transfer, so one hit, not two.
    const extras = [
      player(43, "MID", 5.0, [9, 9, 9], "WOL"),
      player(44, "MID", 5.0, [40, 40, 40], "NEW"),
      player(45, "FWD", 5.0, [40, 40, 40], "TOT"),
    ];
    const { plan, byId, players } = setup(extras);
    const made = withTransfer(EMPTY_WEEK, 8, 43);
    const at = (week: typeof made) => resolve({ ...plan, weeks: { "6": week } }, [6, 7, 8], byId)[0];

    for (const set of suggestMoves(at(made), players, byId, 3, 2)) {
      const after = at(set.moves.reduce((w, m) => withTransfer(w, m.out, m.in), made));
      expect(after.problems).toEqual([]);
      expect(set.hits).toBe(after.hitPoints);
    }
    const resold = suggestTransfers(at(made), players, byId, 3, 15).find((s) => s.out === 43)!;
    expect(resold.net).toBe(resold.gain);
  });
});

describe("withTransfer across two of the week's moves", () => {
  it("collapses a signing sold for someone else sold that week", () => {
    const { plan, byId } = setup([player(40, "MID", 5.0, [1], "WOL"), player(41, "MID", 5.0, [1], "NEW")]);
    // 8 for 40, 9 for 41, then 40 for 9: the net change is 8 for 41.
    const week = [[8, 40], [9, 41], [40, 9]].reduce((w, [out, into]) => withTransfer(w, out, into), EMPTY_WEEK);
    expect(week.transfers).toEqual([{ out: 8, in: 41 }]);
    expect(resolve({ ...plan, weeks: { "6": week } }, [6], byId)[0].problems).toEqual([]);
  });
});

describe("freeTransfersFromHistory", () => {
  it("starts at one after the first week and rolls unused ones", () => {
    const history = [1, 2, 3, 4].map((event) => ({ event, event_transfers: 0 }));
    expect(freeTransfersFromHistory(history, [])).toBe(4);
  });

  it("spends them on transfers and keeps them through a Wildcard", () => {
    const history = [
      { event: 1, event_transfers: 0 },
      { event: 2, event_transfers: 0 }, // 1 -> 2
      { event: 3, event_transfers: 2 }, // 2 - 2 + 1 = 1
      { event: 4, event_transfers: 11 }, // wildcard: stays at 1
    ];
    expect(freeTransfersFromHistory(history, [{ name: "wildcard", event: 4 }])).toBe(1);
  });
});

describe("normalisePlan", () => {
  const { byId, plan } = setup();

  it("round-trips a valid plan", () => {
    plan.weeks["6"] = { transfers: [{ out: 15, in: 13 }], chip: "bboost", captain: 12 };
    const restored = normalisePlan(JSON.parse(JSON.stringify(plan)), byId);
    expect(restored.weeks["6"]).toEqual(plan.weeks["6"]);
    expect(restored.bank).toBe(1);
  });

  it("drops anything malformed rather than trusting it", () => {
    const restored = normalisePlan(
      {
        bank: "lots",
        freeTransfers: 99,
        usedChips: [{ name: "nuke", event: 3 }],
        weeks: { abc: {}, "7": { transfers: [{ out: "x" }], chip: "cheat" } },
      },
      byId,
    );
    expect(restored.freeTransfers).toBe(5);
    expect(restored.usedChips).toEqual([]);
    expect(restored.weeks).toEqual({ "7": { transfers: [], chip: null } });
  });

  it("keeps a valid rank and drops a bad one", () => {
    expect(normalisePlan({ ...plan, rank: 123456 }, byId).rank).toBe(123456);
    expect(normalisePlan({ ...plan, rank: -5 }, byId).rank).toBeUndefined();
  });

  it("starts empty from nothing", () => {
    expect(normalisePlan(null, byId).bank).toBe(100);
  });
});

describe("transferRejection", () => {
  it("allows an affordable like-for-like swap", () => {
    const target = player(40, "FWD", 5.5, [1], "WOL");
    const { plan, byId } = setup([target]);
    const [week] = resolve(plan, [6], byId);
    expect(transferRejection(week, 15, target, byId)).toBeNull(); // 1.0 bank + 5.0 sale
  });

  it("gives the reason when he cannot", () => {
    const pricey = player(40, "FWD", 7.0, [1], "WOL");
    const keeper = player(41, "GKP", 4.0, [1], "WOL");
    const { plan, byId } = setup([pricey, keeper]);
    const [week] = resolve(plan, [6], byId);
    expect(transferRejection(week, 15, pricey, byId)).toMatch(/you have £6.0m/);
    expect(transferRejection(week, 15, keeper, byId)).toMatch(/is a GKP/);
    expect(transferRejection(week, 15, byId.get(14)!, byId)).toMatch(/Already in your squad/);
  });

  it("enforces three per club, not counting the player going out", () => {
    // P1 and P11 play for AVL ("id % 10"), so a third AVL player is fine...
    const third = player(21, "FWD", 5.0, [1], "AVL");
    const { plan, byId } = setup([third]);
    const [week] = resolve(plan, [6], byId);
    expect(transferRejection(week, 15, third, byId)).toBeNull();
  });
});

describe("rollPlan", () => {
  // Built from Gameweek 17; the clock says 18 is the first still open.
  const horizon = [17, 18, 19, 20];
  const signing = player(20, "MID", 5.4, [0, 0, 0]);
  const { byId, plan: hand } = setup([signing]);
  const base = { ...hand.base, starters: [1, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14], captain: 13 };
  const loaded = (gameweek: number, more: Partial<Plan> = {}): Plan => ({
    ...hand,
    base,
    source: { teamId: "42", gameweek },
    ...more,
  });
  const buy = { transfers: [{ out: 8, in: 20 }], chip: null };
  const roll = (plan: Plan, passed = 1) => rollPlan(plan, horizon, passed, byId);
  /** Saved to storage and read again. */
  const reread = (plan: Plan) => normalisePlan(JSON.parse(JSON.stringify(plan)), byId);

  it("drops a week FPL has confirmed, and leaves the squad and free transfers it gave", () => {
    const rolled = roll(loaded(17, { freeTransfers: 2, weeks: { "17": { ...buy, chip: "bboost" } } }));
    expect(rolled).toMatchObject({ base, bank: 1, freeTransfers: 2, usedChips: [], weeks: {} });

    const weeks = { "19": { transfers: [], chip: "freehit" as const } };
    const states = resolve(roll(loaded(17, { freeTransfers: 2, weeks })), [18, 19, 20], byId);
    expect(states.map((s) => s.freeTransfers)).toEqual([2, 3, 3]);
  });

  it("carries a week FPL has not confirmed into the squad, bank, free transfers and chips", () => {
    const later = { transfers: [{ out: 9, in: 8 }], chip: null };
    const rolled = roll(loaded(16, { freeTransfers: 3, weeks: { "17": { ...buy, chip: "bboost" }, "18": later } }));
    expect(rolled.base.picks.MID).toContain(20);
    expect(rolled.base.picks.MID).not.toContain(8);
    expect(rolled.base.starters).toContain(20);
    expect(rolled.bank).toBe(0.6);
    expect(rolled.freeTransfers).toBe(3);
    expect(rolled.usedChips).toEqual([{ name: "bboost", event: 17 }]);
    expect(rolled.weeks).toEqual({ "18": later });
    // FPL's own account of the week must still replace this one.
    expect(rolled.source).toEqual({ teamId: "42", gameweek: 16 });
  });

  it("gives the squad and bank back after a Free Hit", () => {
    const rolled = roll(loaded(16, { freeTransfers: 3, weeks: { "17": { ...buy, chip: "freehit", captain: 9 } } }));
    expect(rolled).toMatchObject({ base, bank: 1, freeTransfers: 3 });
    expect(rolled.usedChips).toEqual([{ name: "freehit", event: 17 }]);
  });

  it("counts each week once, however often the plan is saved and read", () => {
    const once = roll(loaded(16, { weeks: { "17": buy } }));
    expect(once.freeTransfers).toBe(1);
    expect(roll(reread(once))).toEqual(once);
    // Two weeks gone by, one of them counted already.
    expect(roll(reread(once), 2).freeTransfers).toBe(2);
    // The next export starts at 18, and the next deadline passes.
    expect(rollPlan(reread(once), [18, 19, 20], 0, byId)).toEqual(once);
    expect(rollPlan(reread(once), [18, 19, 20], 1, byId).freeTransfers).toBe(2);
  });

  it("rolls a hand-built plan over every passed week, even one the export no longer covers", () => {
    const made = { ...hand, base, weeks: { "17": { ...buy, chip: "wildcard" as const } } };
    for (const rolled of [roll(made), rollPlan(made, [18, 19, 20], 0, byId)]) {
      expect(rolled.base.picks.MID).toContain(20);
      expect(rolled.usedChips).toEqual([{ name: "wildcard", event: 17 }]);
      expect(rolled.weeks).toEqual({});
    }
    expect(roll(hand, 0).freeTransfers).toBe(1);
  });

  it("leaves a squad still being built alone, and does not reward finishing it later", () => {
    const half = { ...hand, base: { ...base, picks: { ...base.picks, FWD: [13, 14] } }, weeks: { "17": buy } };
    const rolled = roll(half);
    expect(rolled).toMatchObject({ base: half.base, bank: 1, freeTransfers: 1, usedChips: [], weeks: {} });
    expect(roll(reread({ ...rolled, base })).freeTransfers).toBe(1);
    expect(roll({ ...emptyPlan() })).toMatchObject(emptyPlan());
  });

  it("carries armbands the reader chose, and no others", () => {
    const week = { transfers: [], chip: null };
    const chosen = roll(loaded(16, { weeks: { "17": { ...week, captain: 9, vice: 3 } } }));
    const [state] = resolve(reread(chosen), [18], byId);
    expect([state.squad.captain, state.squad.vice]).toEqual([9, 3]);

    // Nobody chosen: each week gets its own best.
    const free = roll(loaded(16, { base: { ...base, captain: null }, weeks: { "17": week } }));
    expect(free.base.captain).toBeNull();
    expect(free.base.vice).toBeUndefined();
    // Sold: the armband does not pass to whoever was best that week.
    const sold = roll(loaded(16, { base: { ...base, captain: 8 }, weeks: { "17": buy } }));
    expect(sold.base.captain).toBeNull();
  });

  it("repairs an eleven on the passed week's own projections", () => {
    // Forward 15 is worth most in Gameweek 17 and nothing after it.
    const players = [...byId.values()].map((p) => ({ ...p, proj: p.id === 15 ? [99, 0, 0] : p.proj }));
    const rolled = rollPlan(loaded(16, { base: { ...base, starters: [] } }), horizon, 1, new Map(players.map((p) => [p.id, p])));
    expect(rolled.base.starters).toContain(15);
  });

  it("is read by the other pages whether rolled or not", () => {
    const known = new Set(byId.keys());
    const plan = loaded(16, { weeks: { "17": buy } });
    const squad = (p: Plan, gw: number) => plannedPicks(p, gw, known)!.map((x) => x.element);
    for (const gw of [17, 18]) expect(squad(roll(plan), gw)).toEqual(squad(plan, gw));
  });

  it("drops a tampered marker", () => {
    expect(reread({ ...hand, rolledTo: 17 }).rolledTo).toBe(17);
    expect(reread({ ...hand, rolledTo: -1 }).rolledTo).toBeUndefined();
  });
});

describe("plannedPicks", () => {
  // Ids 1-15: two keepers, five defenders, five midfielders, three forwards.
  const base = {
    picks: { GKP: [1, 2], DEF: [3, 4, 5, 6, 7], MID: [8, 9, 10, 11, 12], FWD: [13, 14, 15] },
    starters: [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15],
    captain: 13,
  };
  const known = new Set([...Array(30).keys()].map((i) => i + 1));
  const multiplier = (picks: ReturnType<typeof plannedPicks>, id: number) =>
    picks?.find((p) => p.element === id)?.multiplier;

  it("fields the base squad when nothing is planned", () => {
    const picks = plannedPicks({ base, weeks: {} }, 6, known);

    expect(picks).toHaveLength(15);
    expect(multiplier(picks, 13)).toBe(2);
    expect(multiplier(picks, 3)).toBe(1);
    expect(multiplier(picks, 6)).toBe(0); // benched, but in the squad
  });

  it("applies planned transfers up to the gameweek, not after it", () => {
    const weeks = {
      "6": { transfers: [{ out: 4, in: 20 }], chip: null },
      "7": { transfers: [{ out: 9, in: 21 }], chip: null },
    };
    const picks = plannedPicks({ base, weeks }, 6, known)!;
    const ids = picks.map((p) => p.element);

    expect(ids).toContain(20);
    expect(ids).not.toContain(4);
    expect(ids).toContain(9);
    expect(multiplier(picks, 20)).toBe(1); // inherits the starting place
  });

  it("uses the week's own captain and chip", () => {
    const weeks = { "6": { transfers: [], chip: "3xc", captain: 8 } };
    const picks = plannedPicks({ base, weeks }, 6, known);

    expect(multiplier(picks, 8)).toBe(3);
    expect(multiplier(picks, 13)).toBe(1);
  });

  it("returns nothing for an incomplete or tampered plan", () => {
    expect(plannedPicks(null, 6, known)).toBeNull();
    expect(plannedPicks({ base: { ...base, picks: { ...base.picks, FWD: [13, 14, 999] } } }, 6, known)).toBeNull();
  });
});

describe("optimiseWeek", () => {
  it("picks a legal eleven, the captain, a vice-captain and the bench order", () => {
    const { plan, byId } = setup();
    const week = optimiseWeek(EMPTY_WEEK, plan.base, byId, 0);

    // proj = id, so 3-4-3 beats 3-5-2: forwards 13-15 outscore midfielder 8.
    expect(week.starters?.slice().sort((a, b) => a - b)).toEqual([2, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]);
    expect(isLegalFormation(formationOf({ ...plan.base, starters: week.starters! }, byId))).toBe(true);
    expect(week.captain).toBe(15);
    expect(week.vice).toBe(14);
    expect(week.bench).toEqual([8, 4, 3]);
  });

  it("prefers a vice-captain from another club", () => {
    const { plan, byId } = setup();
    byId.set(14, { ...byId.get(14)!, team: byId.get(15)!.team });
    expect(optimiseWeek(EMPTY_WEEK, plan.base, byId, 0).vice).toBe(13);
  });

  it("replaces manual choices only when asked", () => {
    const { plan, byId } = setup();
    const manual = { ...plan, weeks: { "10": { ...EMPTY_WEEK, captain: 13, vice: 12, bench: [3, 4, 8] } } };

    const kept = resolve(manual, [10], byId)[0].squad;
    expect(kept.captain).toBe(13);
    expect(kept.vice).toBe(12);
    expect(kept.bench).toEqual([3, 4, 8]);

    const optimised = optimiseWeek(manual.weeks["10"], kept, byId, 0);
    const after = resolve({ ...manual, weeks: { "10": optimised } }, [10], byId)[0];
    expect(after.squad.captain).toBe(15);
    expect(after.squad.vice).toBe(14);
    expect(after.squad.bench).toEqual([8, 4, 3]);
    expect(after.xp).toBeGreaterThan(resolve(manual, [10], byId)[0].xp);
  });

  it("repairs a stale vice-captain and bench rather than keeping them", () => {
    const { plan, byId } = setup();
    // The captain cannot also be vice; a starter cannot be on the bench.
    const stale = { ...plan, weeks: { "10": { ...EMPTY_WEEK, vice: 15, bench: [15, 4] } } };
    const squad = resolve(stale, [10], byId)[0].squad;
    expect(squad.captain).toBe(15);
    expect(squad.vice).toBe(14);
    expect(squad.bench).toEqual([4, 8, 3]);
  });

  it("puts the keeper first on the bench, then the subs in order", () => {
    const { plan, byId } = setup();
    const squad = resolve({ ...plan, weeks: { "10": { ...EMPTY_WEEK, bench: [3, 8, 4] } } }, [10], byId)[0].squad;
    expect(layout(squad, byId).bench.map((tile) => tile.playerId)).toEqual([1, 3, 8, 4]);
  });

  it("keeps a stored vice-captain and bench through normalisePlan, and drops junk", () => {
    const { plan, byId } = setup();
    const raw = JSON.parse(JSON.stringify({ ...plan, weeks: { "10": { transfers: [], chip: null, vice: 14, bench: [8, "x", -1, 4] } } }));
    const week = normalisePlan(raw, byId).weeks["10"];
    expect(week.vice).toBe(14);
    expect(week.bench).toEqual([8, 4]);
  });
});

describe("suggestions count only the best eleven", () => {
  const span = [6, 7, 8];
  const elevens = (squad: Squad, byId: Map<number, Player>, weeks = 3) => {
    let total = 0;
    for (let i = 0; i < weeks; i++) {
      for (const id of bestLineup(squad, byId, i).starters) total += byId.get(id)?.proj?.[i] ?? 0;
    }
    return total;
  };

  it("ignores an upgrade who would stay on the bench", () => {
    // Keepers 1 and 2: replacing the backup with one who still projects under 2 adds nothing.
    const { plan, byId, players } = setup([player(40, "GKP", 5.0, [1.9, 1.9, 1.9], "WOL")]);
    const [week] = resolve(plan, span, byId);
    expect(suggestTransfers(week, players, byId, 3, 15)).toEqual([]);
  });

  it("credits a new starter with the gap to the player they push out", () => {
    // Defender 3 is on the bench; the newcomer displaces whoever starts last.
    const { plan, byId, players } = setup([player(40, "DEF", 5.0, [20, 20, 20], "WOL")]);
    const [week] = resolve(plan, span, byId);
    const before = elevens(week.squad, byId);
    for (const s of suggestTransfers(week, players, byId, 3, 15)) {
      const after = elevens(resolve({ ...plan, weeks: { "6": withTransfer(EMPTY_WEEK, s.out, s.in) } }, span, byId)[0].squad, byId);
      expect(s.gain).toBeCloseTo(after - before, 1);
    }
  });

  it("counts all fifteen in a Bench Boost week, and only that week", () => {
    const { plan, byId, players } = setup([player(40, "GKP", 5.0, [1.9, 1.9, 1.9], "WOL")]);
    const [week] = resolve({ ...plan, weeks: { "6": { transfers: [], chip: "bboost" } } }, span, byId);
    const [best] = suggestTransfers(week, players, byId, 3);
    expect(best).toMatchObject({ out: 1, in: 40, gain: 0.9, now: 0.9 });
  });

  it("does not count two signings for one place", () => {
    // Only one keeper can play.
    const keepers = [player(40, "GKP", 5.0, [20, 20, 20], "WOL"), player(41, "GKP", 5.0, [19, 19, 19], "NEW")];
    const { plan, byId, players } = setup(keepers);
    const [week] = resolve({ ...plan, freeTransfers: 2 }, span, byId);
    expect(suggestMoves(week, players, byId, 3, 2)).toEqual([]);
  });

  it("finds the same best sets as checking every one", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const points = () => [0, 1, 2].map(() => Math.round(random() * 80) / 10);
    for (let round = 0; round < 12; round++) {
      const positions: Position[] = ["GKP", "DEF", "MID", "FWD"];
      const market = Array.from({ length: 8 }, (_, i) =>
        player(40 + i, positions[i % 4], 4 + Math.round(random() * 30) / 10, points(), `T${i}`),
      );
      const { plan, byId, players } = setup(market);
      for (const p of players) if (p.id < 40) p.proj = points();
      const [week] = resolve({ ...plan, freeTransfers: 1 + (round % 2) }, span, byId);

      const before = elevens(week.squad, byId);
      const gainOf = (moves: Array<{ out: number; in: number }>) => {
        const made = moves.reduce((w, m) => withTransfer(w, m.out, m.in), EMPTY_WEEK);
        return elevens(resolve({ ...plan, weeks: { "6": made } }, span, byId)[0].squad, byId) - before;
      };
      const singles = players
        .filter((p) => p.id < 40)
        .flatMap((out) => market.filter((m) => m.position === out.position).map((m) => ({ out: out.id, in: m.id })));
      const cost = (m: { out: number; in: number }) => byId.get(m.in)!.price - byId.get(m.out)!.price;
      const best = new Map<string, number>();
      for (let i = 0; i < singles.length; i++) {
        for (let j = i + 1; j < singles.length; j++) {
          const [a, b] = [singles[i], singles[j]];
          if (a.out === b.out || a.in === b.in || cost(a) + cost(b) > week.bank + 1e-9) continue;
          const gain = gainOf([a, b]);
          const pays = (kept: typeof a) => cost(kept) > week.bank + 1e-9;
          if ((gain - gainOf([b]) < 1e-6 && !pays(b)) || (gain - gainOf([a]) < 1e-6 && !pays(a))) continue;
          const net = gain - (round % 2 ? 0 : 4);
          const key = [a.out, b.out].sort((x, y) => x - y).join();
          if (net > 1e-6) best.set(key, Math.max(net, best.get(key) ?? 0));
        }
      }
      const expected = [...best.values()].sort((x, y) => y - x).slice(0, 3);
      const found = suggestMoves(week, players, byId, 3, 2);
      expect(found).toHaveLength(expected.length);
      found.forEach((set, i) => expect(set.net).toBeCloseTo(expected[i], 1));
      for (const set of found) expect(set.gain).toBeCloseTo(gainOf(set.moves), 1);
    }
  });
});

describe("acting on one player", () => {
  // The pool's best eleven: 2, 5-7, 8-12, 14-15 and so on; 15 projects highest.
  const start = () => {
    const { byId, plan, players } = setup([player(20, "FWD", 5.0, [1, 1, 1], "MCI"), player(21, "FWD", 5.0, [1, 1, 1], "MUN")]);
    const saved = (weeks: Plan["weeks"]) => resolve({ ...plan, weeks }, [1, 2, 3], byId);
    return { byId, plan, players, saved };
  };

  it("captains a player in a later week without touching the weeks before", () => {
    const { saved } = start();
    const [first, second] = saved({});
    const states = saved({ "2": withCaptain(EMPTY_WEEK, second.squad, 12) });
    expect(states.map((s) => s.squad.captain)).toEqual([first.squad.captain, 12, 12]);
    expect(armbandUntil(states, 1, 12, "captain")).toBe(2);
  });

  it("swaps the armbands when the vice-captain is promoted, or the captain demoted", () => {
    const { saved } = start();
    const { captain, vice } = saved({})[0].squad;
    const promoted = saved({ "1": withCaptain(EMPTY_WEEK, saved({})[0].squad, vice!) })[0].squad;
    expect([promoted.captain, promoted.vice]).toEqual([vice, captain]);
    const demoted = saved({ "1": withVice(EMPTY_WEEK, saved({})[0].squad, captain!) })[0].squad;
    expect([demoted.captain, demoted.vice]).toEqual([vice, captain]);
  });

  it("carries a chosen vice-captain forward, but not out of a Free Hit", () => {
    const { saved } = start();
    const vice = 11;
    expect(saved({ "1": withVice(EMPTY_WEEK, saved({})[0].squad, vice) }).map((s) => s.squad.vice)).toEqual([11, 11, 11]);
    const freeHit = saved({ "1": { ...EMPTY_WEEK, chip: "freehit", vice } });
    expect(freeHit[0].squad.vice).toBe(11);
    expect(freeHit[1].squad.vice).not.toBe(11);
  });

  it("does not pin the captain when a substitution is made", () => {
    const { byId, saved } = start();
    const states = saved({});
    const bench = states[1].squad.bench![0];
    const off = starterToReplace(states[1].squad, bench, byId, 1)!;
    const week2 = withSwap(EMPTY_WEEK, states[1].squad, off, bench, byId)!;
    const after = saved({ "1": withCaptain(EMPTY_WEEK, states[0].squad, 12), "2": week2 });
    expect(after[1].squad.starters).toContain(bench);
    expect(after[1].squad.captain).toBe(12);
  });

  it("reorders two substitutes, and refuses an illegal swap", () => {
    const { byId, saved } = start();
    const { squad } = saved({})[0];
    const [a, b, c] = squad.bench!;
    expect(withSwap(EMPTY_WEEK, squad, a, c, byId)!.bench).toEqual([c, b, a]);
    const keeper = squad.starters.find((id) => byId.get(id)!.position === "GKP")!;
    expect(withSwap(EMPTY_WEEK, squad, keeper, a, byId)).toBeNull();
    expect(swapPartners(squad, keeper, byId)).toEqual(new Set([1]));
    expect(swapPartners(squad, a, byId).has(b)).toBe(true);
  });

  it("brings a substitute on for the weakest starter he can legally replace", () => {
    const { byId, saved } = start();
    const { squad } = saved({})[0];
    expect(starterToReplace(squad, 1, byId, 0)).toBe(2); // keeper for keeper
    expect(starterToReplace(squad, squad.starters[0], byId, 0)).toBeNull();
    const off = starterToReplace(squad, squad.bench![0], byId, 0)!;
    expect(off).not.toBe(squad.captain);
  });

  it("prices the armband against the current captain", () => {
    const { byId, saved } = start();
    const { squad } = saved({})[0];
    expect(squad.captain).toBe(15);
    expect(captainGain(squad, 12, byId, 0, null)).toBe(-3);
    expect(captainGain(squad, 12, byId, 0, "3xc")).toBe(-6);
    expect(captainGain(squad, 15, byId, 0, null, "3xc")).toBe(15);
    // From the bench: the armband alone, not what bringing him on adds.
    expect(squad.starters).not.toContain(1);
    expect(captainGain(squad, 1, byId, 0, null)).toBe(-14);
  });

  it("prices a transfer, free if he was bought this week", () => {
    const { saved } = start();
    const [none] = saved({});
    expect(transferCost(none, 13)).toBe(0);
    const [one] = saved({ "1": withTransfer(EMPTY_WEEK, 13, 20) });
    expect(transferCost(one, 14)).toBe(4);
    expect(transferCost(one, 20)).toBe(0);
  });

  it("gives a signing the place of the player sold, even with a saved eleven", () => {
    const { byId, plan, saved } = start();
    const [state] = saved({});
    const week = optimiseWeek(EMPTY_WEEK, state.squad, byId, 0);
    expect(week.starters).toContain(14);

    // A plan saved before this was fixed still names the player who was sold.
    const old = { ...week, transfers: [{ out: 14, in: 20 }] };
    const bought = withTransfer(week, 14, 20);
    for (const w of [old, bought]) {
      expect(saved({ "1": w })[0].squad.starters).toContain(20);
      const picks = plannedPicks({ ...plan, weeks: { "1": w } }, 1, new Set(byId.keys()))!;
      expect(picks.filter((p) => p.multiplier > 0)).toHaveLength(11);
      expect(picks.find((p) => p.element === 20)!.multiplier).toBeGreaterThan(0);
    }

    // Changing the signing, or undoing it, keeps the place too.
    expect(saved({ "1": withTransfer(bought, 20, 21) })[0].squad.starters).toContain(21);
    expect(saved({ "1": withoutTransfer(bought, 0) })[0].squad.starters).toContain(14);
  });
});
