import { describe, expect, it } from "vitest";

import { confirmedGameweek, planStatus, playedChips, refreshPlan, squadFromPicks } from "@/lib/import-team";
import { emptyPlan, normalisePlan } from "@/lib/plan";
import type { Player, Position } from "@/lib/types";

function roster(): Map<number, Player> {
  const shape: Array<[Position, number]> = [["GKP", 2], ["DEF", 5], ["MID", 5], ["FWD", 3]];
  const players: Player[] = [];
  let id = 1;
  for (const [position, count] of shape) {
    for (let i = 0; i < count; i++, id++) {
      players.push({ id, position, price: 5, proj: [id], team: `T${id}` } as Player);
    }
  }
  return new Map(players.map((p) => [p.id, p]));
}

/** FPL's pick order: 1-11 start. Here: GK 1, DEF 3-6, MID 8-11, FWD 13-14 start. */
const picks = [1, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 2, 7, 12, 15].map((element, i) => ({
  element,
  position: i + 1,
  is_captain: element === 14,
}));

describe("squadFromPicks", () => {
  it("keeps FPL's starting eleven and captain", () => {
    const squad = squadFromPicks(picks, roster());
    expect(squad.starters.sort((a, b) => a - b)).toEqual([1, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14]);
    expect(squad.captain).toBe(14);
    expect(squad.picks.FWD).toEqual([13, 14, 15]);
  });

  it("survives a player who has left the league", () => {
    const byId = roster();
    byId.delete(13);
    const squad = squadFromPicks(picks, byId);
    expect(squad.picks.FWD.filter((id) => id !== undefined)).toHaveLength(2);
    expect(squad.starters).not.toContain(13);
  });
});

describe("history", () => {
  const history = {
    current: [
      { event: 4, event_transfers: 0, bank: 5 },
      { event: 5, event_transfers: 1, bank: 3 },
    ],
    chips: [
      { name: "wildcard", event: 3 },
      { name: "manager", event: 4 },
    ],
  };

  it("loads the latest confirmed gameweek", () => {
    expect(confirmedGameweek(history)).toBe(5);
  });

  it("keeps only the chips the planner models", () => {
    expect(playedChips(history)).toEqual([{ name: "wildcard", event: 3 }]);
  });
});

describe("keeping a plan in step with your team", () => {
  const byId = roster();
  const base = squadFromPicks(picks, byId);
  const loaded = (gameweek: number, teamId = "42") => ({
    ...emptyPlan(),
    base,
    source: { teamId, gameweek },
  });

  it("calls an untouched planner empty", () => {
    expect(planStatus(emptyPlan(), "42", 10)).toBe("empty");
  });

  it("knows a plan is current or behind the team's confirmed gameweek", () => {
    expect(planStatus(loaded(10), "42", 10)).toBe("current");
    expect(planStatus(loaded(9), "42", 10)).toBe("behind");
    // Rolled on without FPL: still waiting for the real thing.
    expect(planStatus({ ...loaded(9), rolledTo: 10 }, "42", 10)).toBe("behind");
  });

  it("leaves a hand-built plan, or another team's, alone", () => {
    expect(planStatus({ ...emptyPlan(), base }, "42", 10)).toBe("other");
    expect(planStatus(loaded(9, "7"), "42", 10)).toBe("other");
  });

  it("refreshes the squad but keeps only weeks still to come", () => {
    const stored = {
      ...loaded(9),
      bank: 0.5,
      weeks: {
        "10": { transfers: [{ out: 1, in: 99 }], chip: null },
        "11": { transfers: [], chip: "wildcard" as const },
        "12": { transfers: [{ out: 3, in: 98 }], chip: null },
      },
    };
    const imported = { ...loaded(10), bank: 2.3, freeTransfers: 2 };
    const refreshed = refreshPlan({ ...stored, rolledTo: 10 }, imported, 11);
    expect(refreshed.rolledTo).toBeUndefined();
    expect(refreshed.bank).toBe(2.3);
    expect(refreshed.freeTransfers).toBe(2);
    expect(refreshed.source).toEqual({ teamId: "42", gameweek: 10 });
    expect(Object.keys(refreshed.weeks)).toEqual(["11", "12"]);
  });

  it("keeps a valid source through storage and drops a tampered one", () => {
    expect(normalisePlan(loaded(9), byId).source).toEqual({ teamId: "42", gameweek: 9 });
    expect(normalisePlan({ ...loaded(9), source: { teamId: "<x>", gameweek: 9 } }, byId).source).toBeUndefined();
    expect(normalisePlan({ ...loaded(9), source: { teamId: "42", gameweek: -1 } }, byId).source).toBeUndefined();
  });
});
