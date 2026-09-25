import { describe, expect, it } from "vitest";

import { bandForRank, chanceNow, exposure, extremes, marginOfError, projectBand, templateXI } from "@/lib/eo";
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
