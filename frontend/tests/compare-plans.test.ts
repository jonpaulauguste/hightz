/** Comparing two versions of a plan: only what differs, and totals that survive a Free Hit. */
import { describe, expect, it } from "vitest";

import { chipsPlanned, comparePlans, runTotals } from "@/lib/compare-plans";
import { type Plan, resolve, type WeekPlan } from "@/lib/plan";
import { emptySquad, SQUAD_SHAPE, POSITIONS } from "@/lib/squad";
import type { Player } from "@/lib/types";

const GWS = [18, 19, 20];

function setup() {
  const base = emptySquad();
  const players: Player[] = [];
  const add = (position: Player["position"], proj: number) => {
    const id = players.length + 1;
    players.push({ id, web_name: `P${id}`, position, price: 5, proj: [proj, proj, proj], team: `T${id}` } as Player);
    return id;
  };
  for (const position of POSITIONS)
    for (let i = 0; i < SQUAD_SHAPE[position]; i++) base.picks[position][i] = add(position, players.length + 1);
  const star = add("FWD", 50);
  players[star - 1].price = 5.5;
  const plan: Plan = { base, bank: 1, freeTransfers: 3, usedChips: [], weeks: {} };
  const byId = new Map(players.map((p) => [p.id, p]));
  const run = (weeks: Record<string, WeekPlan>) => resolve({ ...plan, weeks }, GWS, byId);
  return { star, run };
}

describe("comparing two versions of a plan", () => {
  const { star, run } = setup();
  const freeHit: WeekPlan = { transfers: [{ out: 15, in: star }], chip: "freehit" };
  const a = run({ "18": freeHit });
  const b = run({ "19": freeHit });

  it("finds nothing between two copies", () => {
    expect(comparePlans(a, a).every((week) => week.same && !week.onlyA.length && !week.onlyB.length)).toBe(true);
  });

  it("reports only the weeks and players a Free Hit changes", () => {
    const weeks = comparePlans(a, b);
    expect(weeks.map((week) => week.same)).toEqual([false, false, true]);
    expect(weeks[0].onlyA).toContainEqual({ id: star, starts: true });
    expect(weeks[0].onlyB.map((d) => d.id)).toContain(15);
    expect(weeks[1].onlyB).toContainEqual({ id: star, starts: true });
  });

  it("counts a player who starts in one version and is benched in the other", () => {
    const [start] = run({});
    // One keeper for the other, which keeps any shape legal.
    const [swap, off] = start.squad.starters.includes(1) ? [1, 2] : [2, 1];
    const starters = start.squad.starters.map((id) => (id === swap ? off : id));
    const [week] = comparePlans(run({}), run({ "18": { transfers: [], chip: null, starters } }));
    expect(week.onlyA).toEqual([{ id: swap, starts: true }, { id: off, starts: false }]);
    expect(week.onlyB).toEqual([{ id: off, starts: true }, { id: swap, starts: false }]);
  });

  it("totals the chosen gameweeks, and reverts a Free Hit's bank", () => {
    const total = runTotals(a, 0, 1, 1);
    expect(total.xp).toBeCloseTo(a[0].xp + a[1].xp);
    expect(a[0].bank).toBe(0.5);
    // Ending on the Free Hit: its squad cost more, but that money comes back.
    expect(runTotals(a, 0, 0, 1)).toMatchObject({ bank: 1, freeTransfers: 3, hits: 0 });
    expect(runTotals(b, 0, 1, 1)).toMatchObject({ bank: 1, freeTransfers: 4 });
  });

  it("names the chips each version plays", () => {
    expect(chipsPlanned(b)).toEqual([{ chip: "freehit", gameweek: 19 }]);
  });
});
