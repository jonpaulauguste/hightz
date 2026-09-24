import { describe, expect, it } from "vitest";

import { confirmedGameweek, playedChips, squadFromPicks } from "@/lib/import-team";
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
