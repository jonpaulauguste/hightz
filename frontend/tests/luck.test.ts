import { describe, expect, it } from "vitest";

import {
  breakdown,
  carryOver,
  ledger,
  oneIn,
  ordinal,
  rankLabel,
  signed,
  sortTeams,
  standouts,
} from "@/lib/luck";
import type { LuckEvidence, LuckPlayer, LuckTeam } from "@/lib/types";

const player = (id: number, gap: number, position: LuckPlayer["position"] = "MID"): LuckPlayer =>
  ({ id, name: `P${id}`, position, gap }) as LuckPlayer;

const team = (name: string, gap: number): LuckTeam => ({ team: name, gap }) as LuckTeam;

describe("ordinal", () => {
  it("handles the teens, which break the pattern", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 20, 21, 22, 23].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "20th", "21st", "22nd", "23rd",
    ]);
  });
});

describe("rankLabel", () => {
  it("marks a shared rank", () => {
    expect(rankLabel(10, [9, 10, 10, 12])).toBe("=10th");
    expect(rankLabel(9, [9, 10, 10, 12])).toBe("9th");
  });
});

describe("oneIn", () => {
  it("says nothing about the ordinary", () => {
    expect(oneIn(0.6)).toBeNull();
    expect(oneIn(0.4)).toBeNull();
  });

  it("rounds to numbers people say", () => {
    expect(oneIn(1 / 7.2)).toBe(7);
    expect(oneIn(1 / 43)).toBe(45);
    expect(oneIn(1 / 312)).toBe(300);
  });

  it("treats the impossible as off the scale rather than as zero", () => {
    expect(oneIn(0)).toBe(Infinity);
  });
});

describe("ledger", () => {
  const players = [
    player(1, 12), player(2, -9, "FWD"), player(3, 4), player(4, 0), player(5, -2, "DEF"),
  ];

  it("puts the luckiest first", () => {
    expect(ledger(players, "over", "ALL", 10).map((p) => p.id)).toEqual([1, 3]);
  });

  it("puts the unluckiest first", () => {
    expect(ledger(players, "under", "ALL", 10).map((p) => p.id)).toEqual([2, 5]);
  });

  it("leaves out a player bang on expectation", () => {
    const ids = [...ledger(players, "over", "ALL", 10), ...ledger(players, "under", "ALL", 10)];
    expect(ids.map((p) => p.id)).not.toContain(4);
  });

  it("filters by position and respects the limit", () => {
    expect(ledger(players, "under", "DEF", 10).map((p) => p.id)).toEqual([5]);
    expect(ledger(players, "over", "ALL", 1).map((p) => p.id)).toEqual([1]);
  });
});

describe("standouts", () => {
  it("finds both ends of the clean-sheet table", () => {
    const result = standouts([team("BOU", -1.9), team("HUL", 1.8), team("ARS", 0.2)]);
    expect(result?.lucky.team).toBe("HUL");
    expect(result?.unlucky.team).toBe("BOU");
  });

  it("has nothing to say about an empty table", () => {
    expect(standouts([])).toBeNull();
  });
});

describe("carryOver", () => {
  it("states a zero as zero, with its margin relative to expected points", () => {
    const evidence = { carry_over: 0.001, gap_se: 0.047, xpts_coef: 0.475 } as LuckEvidence;
    expect(carryOver(evidence)).toEqual({ carry: "0%", margin: "19%" });
  });
});

describe("signed", () => {
  it("uses a real minus sign and never signs a zero", () => {
    expect(signed(14.63)).toBe("+14.6");
    expect(signed(-9.2)).toBe("−9.2");
    expect(signed(0.01)).toBe("0.0");
  });
});

describe("breakdown", () => {
  it("splits the gap into goals and assists, using the rescaled xA", () => {
    const groß = {
      position: "MID", goals: 3, xg: 1.77, assists: 4, xa: 0.86, xaFpl: 1.19, gap: 14.6,
    } as LuckPlayer;
    const { goals, assists } = breakdown(groß);

    expect(goals).toBeCloseTo((3 - 1.77) * 5);
    expect(assists).toBeCloseTo((4 - 1.19) * 3);
    expect(goals + assists).toBeCloseTo(14.58);
  });

  it("prices a defender's goal at six", () => {
    const defender = { position: "DEF", goals: 1, xg: 0.5, assists: 0, xaFpl: 0 } as LuckPlayer;
    expect(breakdown(defender).goals).toBeCloseTo(3);
  });
});

describe("sortTeams", () => {
  const teams = [
    { name: "Hull City", rankXgc: 10, gap: 1.8 },
    { name: "Arsenal", rankXgc: 1, gap: 0.4 },
    { name: "Ipswich Town", rankXgc: 20, gap: -1.7 },
    { name: "Brentford", rankXgc: 10, gap: 0.4 },
  ] as LuckTeam[];

  it("puts the best defences first on xGC rank, and reverses", () => {
    expect(sortTeams(teams, "rankXgc", "asc").map((t) => t.name)).toEqual([
      "Arsenal", "Brentford", "Hull City", "Ipswich Town",
    ]);
    expect(sortTeams(teams, "rankXgc", "desc")[0].name).toBe("Ipswich Town");
  });

  it("breaks ties by name so the order is stable", () => {
    expect(sortTeams(teams, "gap", "desc").map((t) => t.name)).toEqual([
      "Hull City", "Arsenal", "Brentford", "Ipswich Town",
    ]);
  });
});
