/**
 * FPL buys a player back for less than his market price once he has risen: you
 * keep half the rise, rounded down. A planner that budgets with market prices
 * offers signings the game will refuse.
 */
import { describe, expect, it } from "vitest";

import {
  emptyPlan,
  normalisePlan,
  type Plan,
  resolve,
  rollPlan,
  suggestMoves,
  suggestTransfers,
  transferRejection,
} from "@/lib/plan";
import { emptySquad, type Squad } from "@/lib/squad";
import type { Player, Position } from "@/lib/types";

const player = (id: number, position: Position, price: number, points = 2): Player =>
  ({ id, web_name: `P${id}`, position, price, proj: [points, points, points], team: `T${id}` }) as Player;

const shape: Array<[Position, number]> = [["GKP", 2], ["DEF", 5], ["MID", 5], ["FWD", 3]];

function world(...extra: Player[]) {
  let id = 1;
  const owned = shape.flatMap(([position, count]) =>
    Array.from({ length: count }, () => player(id++, position, 5)),
  );
  // The last forward has risen £0.7m since he was bought for £5.0m.
  owned[14] = player(15, "FWD", 5.7);
  const players = [...owned, ...extra];
  const byId = new Map(players.map((p) => [p.id, p]));

  const base: Squad = emptySquad();
  const cursor: Record<Position, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const p of owned) base.picks[p.position][cursor[p.position]++] = p.id;
  base.starters = [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15];

  const plan: Plan = { ...emptyPlan(), base, bank: 0.5, paid: { "15": 50 } };
  return { players, byId, plan };
}

const sell15 = { transfers: [{ out: 15, in: 16 }], chip: null };

describe("selling prices", () => {
  const { byId, plan } = world(player(16, "FWD", 5.8));

  it("sells a riser for what was paid plus half the rise", () => {
    const [state] = resolve({ ...plan, weeks: { "1": sell15 } }, [1], byId);
    // 0.5 + 5.3 - 5.8
    expect(state.bank).toBe(0);
  });

  it("sells at the market price once it has fallen below what was paid", () => {
    const [state] = resolve({ ...plan, paid: { "15": 60 }, weeks: { "1": sell15 } }, [1], byId);
    expect(state.bank).toBe(0.4);
  });

  it("uses the market price when what was paid is unknown", () => {
    const [state] = resolve({ ...plan, paid: undefined, weeks: { "1": sell15 } }, [1], byId);
    expect(state.bank).toBe(0.4);
  });

  it("refuses a signing the sale cannot cover", () => {
    const { byId, plan } = world(player(16, "FWD", 6));
    const [state] = resolve(plan, [1], byId);
    expect(transferRejection(state, 15, byId.get(16)!, byId)).toBe("£6.0m — you have £5.8m");
  });

  it("buys back a player sold this week for what he was sold for", () => {
    const { byId, plan } = world(player(16, "FWD", 5));
    const [state] = resolve({ ...plan, bank: 0, weeks: { "1": sell15 } }, [1], byId);
    // 0.3 left over, plus 5.0 from the signing, covers the 5.3 he sold for.
    expect(state.bank).toBe(0.3);
    expect(transferRejection(state, 16, byId.get(15)!, byId)).toBeNull();
  });

  it("suggests only signings the selling price covers", () => {
    const { players, byId, plan } = world(player(16, "FWD", 6, 9), player(17, "FWD", 5.8, 7));
    const [state] = resolve(plan, [1, 2, 3], byId);
    const fromRiser = suggestTransfers(state, players, byId, 3, 15).filter((s) => s.out === 15);
    expect(fromRiser.map((s) => s.in)).toEqual([17]);
    // Nobody else raises enough for either.
    expect(suggestTransfers(state, players, byId, 3, 15)).toHaveLength(1);
  });

  it("pools selling prices when two moves share the money", () => {
    // Selling 15 and 14 raises 5.3 + 5.0, plus 0.5 in the bank: 10.8.
    const { players, byId, plan } = world(player(16, "FWD", 5.4, 9), player(17, "FWD", 5.4, 9));
    const [state] = resolve(plan, [1, 2, 3], byId);
    const [best] = suggestMoves(state, players, byId, 3, 2);
    expect(best.bank).toBe(0);
    const dearer = world(player(16, "FWD", 5.5, 9), player(17, "FWD", 5.4, 9));
    const [short] = resolve(dearer.plan, [1, 2, 3], dearer.byId);
    const sold = suggestMoves(short, dearer.players, dearer.byId, 3, 2).map((s) =>
      s.moves.map((m) => m.out).sort(),
    );
    expect(sold).not.toContainEqual([14, 15]);
  });

  it("gives a Free Hit's purchase prices back with the squad", () => {
    const weeks = { "1": { transfers: [{ out: 15, in: 16 }], chip: "freehit" as const } };
    const [, after] = resolve({ ...plan, weeks }, [1, 2], byId);
    expect(after.paid?.["15"]).toBe(50);
    expect(after.bank).toBe(0.5);
  });

  it("remembers what a planned signing cost once its deadline passes", () => {
    const rolled = rollPlan({ ...plan, weeks: { "1": sell15 } }, [1, 2], 1, byId);
    expect(rolled.paid?.["16"]).toBe(58);
  });

  it("keeps purchase prices through storage and drops tampered ones", () => {
    const stored = { ...plan, paid: { "15": 50, "3": -1, "4": "x", nonsense: 40 } };
    expect(normalisePlan(stored, byId).paid).toEqual({ "15": 50 });
    expect(normalisePlan({ ...plan, paid: "junk" }, byId).paid).toBeUndefined();
  });
});
