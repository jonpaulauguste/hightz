import { describe, expect, it } from "vitest";

import { attackingShare, reasons, headlineReason } from "@/lib/scout-reasons";
import type { ScoutPick } from "@/lib/types";

function pick(overrides: Partial<ScoutPick> = {}): ScoutPick {
  return {
    id: 1,
    code: 1,
    name: "Player",
    team: "ARS",
    teamCode: 3,
    position: "MID",
    price: 7,
    ownership: 12,
    status: "a",
    news: "",
    xp: 20,
    xpPerMatch: 4,
    sources: {
      appearance: 8,
      goals: 6,
      assists: 3,
      cleanSheet: 1,
      defensive: 0,
    },
    evidence: {
      p60: 0.9,
      startedLast: true,
      // Enough of a season played that rotation is worth describing. The
      // early-season case is covered explicitly below.
      teamMatches: 10,
      xg90: 0.3,
      xa90: 0.2,
      dc90: 2,
      minutes: 900,
      teamXg: 1.4,
      teamXgc: 1.3,
      unbeaten: 0,
      winless: 0,
    },
    band: "popular",
    fixtures: [
      { round: 2, opponent: "COV", isHome: true, difficulty: 2, xp: 5 },
      { round: 3, opponent: "MCI", isHome: false, difficulty: 4, xp: 3 },
    ],
    ...overrides,
  };
}

describe("reasons", () => {
  it("leads with a rotation risk, because everything else assumes he plays", () => {
    const [first] = reasons(
      pick({ evidence: { ...pick().evidence, p60: 0.4 } }),
    );

    expect(first.kind).toBe("warning");
    expect(first.text).toContain("40%");
  });

  it("does not quote a start probability two matches into a season", () => {
    // The Ben White case. He played the full ninety last week because his
    // competition for the shirt is injured — something no rate can know. A
    // confident "38% chance of starting" reads as a finding when it is really
    // last season's minutes wearing a percentage sign.
    const early = pick({
      evidence: {
        ...pick().evidence,
        p60: 0.38,
        startedLast: true,
        teamMatches: 1,
      },
    });

    const [first] = reasons(early);

    expect(first.text).not.toMatch(/\d+%/);
    expect(first.text).toContain("Started the last match");
  });

  it("says plainly when someone was left out", () => {
    const unused = pick({
      evidence: {
        ...pick().evidence,
        p60: 0.2,
        startedLast: false,
        teamMatches: 2,
      },
    });

    expect(reasons(unused)[0]).toMatchObject({ kind: "warning" });
    expect(reasons(unused)[0].text).toContain("Left out");
  });

  it("does not blame a player for his club not having kicked off", () => {
    // Half the league has played nothing in the first week of a season.
    // "Has not started yet" reads as a warning about the player when the only
    // fact available is about the calendar.
    const notYet = pick({
      evidence: { ...pick().evidence, startedLast: false, teamMatches: 0 },
    });

    expect(reasons(notYet)[0].kind).not.toBe("warning");
    expect(reasons(notYet)[0].text).toContain("Club has not played");
  });

  it("starts quoting rotation once there is a season to judge it on", () => {
    const settled = pick({
      evidence: {
        ...pick().evidence,
        p60: 0.4,
        startedLast: false,
        teamMatches: 12,
      },
    });

    expect(reasons(settled)[0].text).toContain("40%");
  });

  it("says so when a player is nailed on", () => {
    expect(reasons(pick())[0].text).toBe("As near certain to start as anyone");
  });

  it("mentions a strong attack", () => {
    const said = reasons(
      pick({ evidence: { ...pick().evidence, teamXg: 2.1 } }),
    );

    expect(said.some((r) => r.text.includes("2.10 expected goals"))).toBe(true);
  });

  it("argues a defender's case from clean sheets, not goals", () => {
    const defender = pick({
      position: "DEF",
      sources: {
        appearance: 8,
        goals: 0.5,
        assists: 0.2,
        cleanSheet: 4,
        defensive: 0,
      },
      evidence: { ...pick().evidence, xg90: 0.05, xa90: 0.05, teamXgc: 0.8 },
    });

    expect(reasons(defender).some((r) => r.text.includes("concede just"))).toBe(
      true,
    );
  });

  it("flags a hard run of fixtures", () => {
    const hard = pick({
      fixtures: [
        { round: 2, opponent: "MCI", isHome: false, difficulty: 5, xp: 2 },
        { round: 3, opponent: "LIV", isHome: false, difficulty: 4, xp: 2 },
      ],
    });

    expect(reasons(hard).some((r) => r.kind === "warning")).toBe(true);
  });

  it("mentions an unbeaten run", () => {
    const inForm = pick({ evidence: { ...pick().evidence, unbeaten: 6 } });

    expect(reasons(inForm).some((r) => r.text.includes("unbeaten in 6"))).toBe(
      true,
    );
  });

  it("mentions a bad run rather than hiding it", () => {
    const outOfForm = pick({ evidence: { ...pick().evidence, winless: 5 } });

    expect(
      reasons(outOfForm).some((r) => r.text.includes("without a win in 5")),
    ).toBe(true);
  });

  it("never returns nothing at all", () => {
    const dull = pick({
      sources: {
        appearance: 2,
        goals: 0,
        assists: 0,
        cleanSheet: 0,
        defensive: 0,
      },
      evidence: {
        p60: 0.7,
        xg90: 0,
        xa90: 0,
        dc90: 0,
        minutes: 100,
        teamXg: 1.2,
        teamXgc: 1.4,
        unbeaten: 0,
        winless: 0,
      },
      fixtures: [
        { round: 2, opponent: "COV", isHome: true, difficulty: 3, xp: 2 },
      ],
    });

    expect(reasons(dull).length).toBeGreaterThan(0);
  });

  it("keeps the case short enough to read", () => {
    const loud = pick({
      evidence: {
        ...pick().evidence,
        p60: 0.95,
        teamXg: 2.2,
        teamXgc: 0.7,
        unbeaten: 8,
        dc90: 14,
      },
      sources: {
        appearance: 9,
        goals: 8,
        assists: 4,
        cleanSheet: 3,
        defensive: 2,
      },
    });

    expect(reasons(loud).length).toBeLessThanOrEqual(4);
  });
});

describe("attackingShare", () => {
  it("is most of a forward's projection", () => {
    expect(attackingShare(pick({ xp: 20 }))).toBeCloseTo(0.45);
  });

  it("does not divide by zero", () => {
    expect(attackingShare(pick({ xp: 0 }))).toBe(0);
  });

  describe("defenders", () => {
    const defender = (evidence: Partial<ScoutPick["evidence"]>) =>
      pick({
        position: "DEF",
        sources: {
          appearance: 8,
          goals: 0.5,
          assists: 0.5,
          cleanSheet: 4,
          defensive: 5,
        },
        evidence: {
          ...pick().evidence,
          dc90: 11.2,
          teamXgc: 1.37,
          ...evidence,
        },
      });

    it("argues from upcoming clean-sheet odds, not a season's goals against", () => {
      // Bournemouth concede 1.37 xG a game — not a top defence — but their
      // next five rank 3rd for clean-sheet chances.
      const texts = reasons(
        defender({ cleanSheetChance: 0.31, cleanSheetRank: 3 }),
      ).map((r) => r.text);

      expect(
        texts.some(
          (t) => t.includes("31% clean-sheet chance") && t.includes("3rd best"),
        ),
      ).toBe(true);
    });

    it("says nothing about clean sheets for a poorly ranked run", () => {
      const texts = reasons(
        defender({ cleanSheetChance: 0.18, cleanSheetRank: 15 }),
      ).map((r) => r.text);

      expect(texts.some((t) => t.includes("clean-sheet"))).toBe(false);
    });

    it("quotes his defensive-bonus record once there are matches to quote", () => {
      const texts = reasons(defender({ defconHits: 4, defconMatches: 5 })).map(
        (r) => r.text,
      );

      expect(texts).toContain(
        "Hit the defensive bonus in 4 of 5 — 11.2 actions per 90",
      );
    });

    it("puts the defensive case before the attacking one", () => {
      const out = reasons(
        defender({
          cleanSheetChance: 0.31,
          cleanSheetRank: 3,
          defconHits: 4,
          defconMatches: 5,
        }),
      );
      const firstDefence = out.findIndex((r) => r.kind === "defence");
      const firstAttack = out.findIndex((r) => r.kind === "attack");

      expect(firstDefence).toBeGreaterThanOrEqual(0);
      expect(firstAttack === -1 || firstDefence < firstAttack).toBe(true);
    });
  });
});

describe("headlineReason", () => {
  const nailed = { kind: "minutes", text: "nailed" } as const;
  const attack = { kind: "attack", text: "attack" } as const;
  const warning = { kind: "warning", text: "warning" } as const;

  it("puts a warning ahead of everything", () => {
    expect(headlineReason([nailed, attack, warning])).toBe(warning);
  });

  it("prefers what sets a player apart over his place in the side", () => {
    expect(headlineReason([nailed, attack])).toBe(attack);
    expect(headlineReason([nailed])).toBe(nailed);
  });
});
