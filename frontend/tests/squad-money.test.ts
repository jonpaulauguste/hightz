/**
 * The squad value and bank shown on My team. FPL's own figures are a deadline
 * old, and after a Free Hit they describe a squad you no longer own.
 */
import { describe, expect, it } from "vitest";

import { emptyPlan, type Plan } from "@/lib/plan";
import { plannedMoney, squadMoney, withLivePrices } from "@/lib/squad-now";
import { emptySquad, type Squad } from "@/lib/squad";
import type { Player, Position } from "@/lib/types";

const player = (id: number, position: Position, price: number) =>
  ({ id, web_name: `P${id}`, position, price, proj: [1], team: `T${id}` }) as Player;

const shape: Array<[Position, number]> = [["GKP", 2], ["DEF", 5], ["MID", 5], ["FWD", 3]];
let next = 1;
const owned = shape.flatMap(([position, count]) => Array.from({ length: count }, () => player(next++, position, 5)));
const players = [...owned, player(16, "FWD", 7.2)];
const byId = new Map(players.map((p) => [p.id, p]));

const base: Squad = emptySquad();
const cursor: Record<Position, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
for (const p of owned) base.picks[p.position][cursor[p.position]++] = p.id;

const plan: Plan = { ...emptyPlan(), base, bank: 3 };
const signing = { transfers: [{ out: 15, in: 16 }], chip: null };

describe("squadMoney", () => {
  it("is the fifteen at their current price, plus the bank", () => {
    expect(squadMoney(plan, 19, byId)).toEqual({ value: 78, bank: 3, planned: 0 });
  });

  it("counts a move planned for the next gameweek", () => {
    const planned = { ...plan, weeks: { "19": signing } };
    // 70 kept + 7.2 signed + 0.8 left.
    expect(squadMoney(planned, 19, byId)).toEqual({ value: 78, bank: 0.8, planned: 1 });
  });

  it("ignores a planned Free Hit, which is borrowed rather than owned", () => {
    const planned = { ...plan, weeks: { "19": { ...signing, chip: "freehit" as const } } };
    expect(squadMoney(planned, 19, byId)).toEqual({ value: 78, bank: 3, planned: 0 });
  });

  it("says nothing about a squad with a player missing", () => {
    const short = new Map(byId);
    short.delete(1);
    expect(squadMoney(plan, 19, short)).toBeNull();
  });
});

describe("withLivePrices", () => {
  it("replaces the built price with the current one and leaves the rest", () => {
    const live = withLivePrices(players, [{ id: 1, cost: 51 }]);
    expect(live[0].price).toBe(5.1);
    expect(live[1]).toBe(players[1]);
    expect(players[0].price).toBe(5);
  });

  it("is the same list when there are no live prices", () => {
    expect(withLivePrices(players, [])).toBe(players);
  });
});

describe("plannedMoney", () => {
  const paid = { "14": 40 };

  it("is what every planned move up to the gameweek has left", () => {
    const weeks = { "19": signing, "21": { transfers: [{ out: 16, in: 15 }], chip: null } };
    expect(plannedMoney({ ...plan, paid, weeks }, 20, byId)).toEqual({ bank: 0.8, paid: { "14": 40, "16": 72 } });
  });

  it("is the bank as it stands when nothing is planned", () => {
    expect(plannedMoney({ ...plan, paid }, 19, byId)).toEqual({ bank: 3, paid });
  });
});
