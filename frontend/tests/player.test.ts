import { describe, expect, it } from "vitest";

import { bandShares, defconRecord, headlineStats, seasonColumns, seasonRows, seriesSummary } from "@/lib/player";
import type { Eo, Player, PlayerGameweek, Team } from "@/lib/types";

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

describe("defender view", () => {
  const teams = [{ id: 3, short_name: "BOU" }] as Team[];
  const match = (round: number, defcon: number, minutes = 90, extra: Partial<PlayerGameweek> = {}) =>
    ({
      player_id: 1, round, opponent_team: 3, was_home: 1, kickoff_time: `2026-08-${10 + round}`,
      total_points: 2, minutes, goals_scored: 0, assists: 0, expected_goals: 0.05, expected_assists: 0.05,
      bonus: 0, clean_sheets: 0, defensive_contribution: defcon, saves: 0, expected_goals_conceded: 1,
      yellow_cards: 0, red_cards: 0, ...extra,
    }) as PlayerGameweek;
  const rows = seasonRows(
    [match(1, 12), match(2, 9), match(3, 10, 90, { yellow_cards: 1 }), match(4, 0, 0), match(5, 14, 90, { clean_sheets: 1 })],
    1,
    teams,
  );

  it("counts defensive bonuses only in matches he played", () => {
    expect(defconRecord(rows, "DEF")).toEqual({ hits: 3, played: 4 });
    expect(defconRecord(rows, "MID")).toEqual({ hits: 2, played: 4 }); // midfield bar is 12
    expect(defconRecord(rows, "GKP")).toBeNull();
  });

  it("leads a defender's table with clean sheets and defensive actions, marking what earned points", () => {
    const columns = seasonColumns("DEF");
    const dc = columns.find((c) => c.label === "DC")!;

    expect(columns.slice(0, 2).map((c) => c.label)).toEqual(["CS", "DC"]);
    expect(rows.map((r) => dc.earned!(r))).toEqual([true, false, true, false, true]);
  });

  it("gives a defender his defensive headline numbers", () => {
    const player = {
      position: "DEF", total_points: 30, points_per_game: 6, minutes: 360, defensive_contribution_per_90: 11.2,
      clean_sheets: 1, expected_goal_involvements: 0.4, bonus: 2,
    } as Player;
    const stats = Object.fromEntries(headlineStats(player, rows).map((s) => [s.label, s.value]));

    expect(stats["Defensive bonus"]).toBe("3 of 4");
    expect(stats["Def. actions / 90"]).toBe("11.2");
    expect(stats["Cards"]).toBe("1");
    expect(stats).not.toHaveProperty("xG");
  });
});
