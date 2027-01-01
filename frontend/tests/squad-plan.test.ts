/**
 * Which plan "your squad right now" comes from.
 *
 * A transfer made for the next gameweek is private until its deadline, so the
 * planner is the only record of it. Suggestions that ignore it spend money
 * that has already gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { importTeam, squadFromPicks, squadPlan } from "@/lib/import-team";
import { pack } from "@/lib/packed";
import { emptyPlan, type Plan, resolve } from "@/lib/plan";
import type { Player, Position } from "@/lib/types";

const player = (id: number, position: Position, price: number) =>
  ({ id, web_name: `P${id}`, position, price, proj: [id, id], team: `T${id}` }) as Player;

/** A fifteen at £5m each, plus a £7.2m forward to buy. */
function roster(): Map<number, Player> {
  const shape: Array<[Position, number]> = [["GKP", 2], ["DEF", 5], ["MID", 5], ["FWD", 3]];
  let id = 1;
  const players = shape.flatMap(([position, count]) =>
    Array.from({ length: count }, () => player(id++, position, 5)),
  );
  players.push(player(16, "FWD", 7.2));
  return new Map(players.map((p) => [p.id, p]));
}

const byId = roster();
const base = squadFromPicks(
  Array.from({ length: 15 }, (_, i) => ({ element: i + 1, position: i + 1, is_captain: i === 0 })),
  byId,
);
const team = (gameweek: number): Plan => ({
  ...emptyPlan(),
  base,
  bank: 3,
  freeTransfers: 2,
  source: { teamId: "42", gameweek },
});
const signing = { transfers: [{ out: 15, in: 16 }], chip: null };

describe("squadPlan", () => {
  it("keeps the move planned for the next gameweek", () => {
    const planned = { ...team(18), weeks: { "19": signing } };
    const [state] = resolve(squadPlan(planned, team(18), "current", 19), [19], byId);
    expect(state.bank).toBe(0.8);
    expect(state.squad.picks.FWD).toContain(16);
    expect(state.made).toBe(1);
  });

  it("carries it onto a newer confirmed squad when the plan is behind", () => {
    const planned = { ...team(17), bank: 9, weeks: { "19": signing } };
    const [state] = resolve(squadPlan(planned, team(18), "behind", 19), [19], byId);
    expect(state.bank).toBe(0.8);
  });

  it("uses the confirmed squad while the saved one has a player missing", () => {
    const short = { ...team(18), base: { ...base, picks: { ...base.picks, FWD: [13, 14] } } };
    const [state] = resolve(squadPlan(short, team(18), "current", 19), [19], byId);
    expect(state.squad.picks.FWD).toContain(15);
  });

  it.each(["empty", "other"] as const)("uses the confirmed squad when the plan is %s", (status) => {
    const planned = { ...team(18), bank: 9, weeks: { "19": signing } };
    const [state] = resolve(squadPlan(planned, team(18), status, 19), [19], byId);
    expect(state.bank).toBe(3);
    expect(state.made).toBe(0);
  });
});

describe("importTeam", () => {
  const picks = Array.from({ length: 15 }, (_, i) => ({ element: i + 1, position: i + 1, is_captain: i === 0 }));
  const prices = {
    players: pack([
      { id: 2, cost: 52, cost_start: 2 },
      { id: 3, cost: 50, cost_start: 0 },
    ]),
  };

  /** Answers our own routes; anything missing is a 502. */
  function serve(routes: Record<string, unknown>) {
    vi.stubGlobal("fetch", async (url: string) =>
      url in routes
        ? Response.json(routes[url])
        : Response.json({ error: "Down." }, { status: 502 }),
    );
  }
  const routes = (teamId: string) => ({
    [`/api/entry/${teamId}`]: {
      entry: { name: "Test XI" },
      history: { current: [{ event: 18, event_transfers: 0, bank: 30 }], chips: [] },
    },
    [`/api/picks/${teamId}/18`]: { active_chip: null, entry_history: { bank: 30 }, picks },
    [`/api/entry/${teamId}/purchases`]: {
      gameweek: 18,
      from_start: true,
      paid: [
        { id: 1, cost: 47 },
        { id: 2, cost: null },
      ],
    },
    "/api/prices": prices,
  });

  // Answers are kept for a minute, so each test starts well past the last.
  let clock = Date.now();
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime((clock += 120_000));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("loads what was paid, using the opening price for a player held from the start", async () => {
    serve(routes("101"));
    const imported = await importTeam("101", byId);
    // 52 now, up 2 since the season opened.
    expect(imported.plan.paid).toEqual({ "1": 47, "2": 50 });
  });

  it.each(["/api/entry/102/purchases", "/api/prices"])(
    "still loads the squad, without purchase prices, when %s fails",
    async (broken) => {
      const working: Record<string, unknown> = routes("102");
      delete working[broken];
      serve(working);
      const imported = await importTeam("102", byId);
      expect(imported.plan.bank).toBe(3);
      expect(imported.plan.paid).toBeUndefined();
    },
  );
});

describe("purchase prices for a plan saved without them", () => {
  it("are taken from the confirmed squad", () => {
    const confirmed = { ...team(18), paid: { "15": 40 } };
    expect(squadPlan(team(18), confirmed, "current", 19).paid).toEqual({ "15": 40 });
    expect(squadPlan({ ...team(18), paid: { "15": 45 } }, confirmed, "current", 19).paid).toEqual({ "15": 45 });
  });
});
