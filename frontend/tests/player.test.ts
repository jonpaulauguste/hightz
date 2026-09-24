import { describe, expect, it } from "vitest";

import { bandShares, seasonRows, seriesSummary } from "@/lib/player";
import type { Eo, PlayerGameweek, Team } from "@/lib/types";

describe("seriesSummary", () => {
  it("summarises the days that were sampled and skips the gaps", () => {
    const summary = seriesSummary([null, 5.0, null, 5.2, 5.1], ["d0", "d1", "d2", "d3", "d4"]);
    expect(summary).toEqual({ first: 5.0, last: 5.1, change: 0.1, low: 5.0, high: 5.2, firstDay: "d1" });
  });

  it("is null for a player never sampled", () => {
    expect(seriesSummary([null, null], ["d0", "d1"])).toBeNull();
  });
});

describe("bandShares", () => {
  it("reads each band, and leaves a band blank when he is under 1% there", () => {
    const eo = {
      bands: [
        { label: "Top 10k", players: [{ id: 7, eo: 183, owned: 95, starting: 95, captain: 88 }] },
        { label: "Below 1M", players: [] },
      ],
    } as unknown as Eo;
    const shares = bandShares(eo, 7);
    expect(shares[0]).toEqual({ label: "Top 10k", eo: 183, owned: 95, captain: 88 });
    expect(shares[1].eo).toBeNull();
  });
});

describe("seasonRows", () => {
  it("keeps one player's matches, oldest first, with opponents named", () => {
    const row = (round: number, opponent: number, points: number) =>
      ({ player_id: 1, round, opponent_team: opponent, was_home: 1, kickoff_time: `2026-08-${10 + round}`, total_points: points, minutes: 90, goals_scored: 0, assists: 0, expected_goals: 0.3, expected_assists: 0.1, bonus: 0 }) as PlayerGameweek;
    const teams = [{ id: 7, short_name: "LEE" }, { id: 3, short_name: "BOU" }] as Team[];
    const rows = seasonRows([row(2, 3, 9), { ...row(1, 7, 2), player_id: 1 }, { ...row(1, 7, 5), player_id: 99 }], 1, teams);
    expect(rows.map((r) => [r.round, r.opponent, r.points])).toEqual([[1, "LEE", 2], [2, "BOU", 9]]);
  });
});
