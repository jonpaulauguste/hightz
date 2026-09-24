import { describe, expect, it } from "vitest";

import { formSummary, outcomeShares, rankPhrase, resultLetter } from "@/lib/match";
import type { ClubForm, MatchOdds } from "@/lib/types";

describe("outcomeShares", () => {
  it("always adds up to exactly 100", () => {
    const shares = outcomeShares({ homeWin: 0.3333, draw: 0.3333, awayWin: 0.3334 } as MatchOdds);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("keeps the ordinary case as rounded", () => {
    expect(outcomeShares({ homeWin: 0.534, draw: 0.238, awayWin: 0.228 } as MatchOdds)).toEqual([53, 24, 23]);
  });
});

describe("rankPhrase", () => {
  it("names the ends of the table and ranks the rest", () => {
    expect(rankPhrase(1)).toBe("best in the league");
    expect(rankPhrase(20)).toBe("worst in the league");
    expect(rankPhrase(6)).toBe("6th");
  });
});

describe("formSummary", () => {
  it("reads as a sentence fragment", () => {
    const form = { season: { xg: 1.7, xgc: 0.81, rankXg: 6, rankXgc: 1 } } as ClubForm;
    expect(formSummary(form)).toBe("1.70 xG created a game (6th), 0.81 allowed (best in the league)");
  });
});

describe("resultLetter", () => {
  it("reads the result from each side's goals", () => {
    expect(resultLetter(2, 0)).toBe("W");
    expect(resultLetter(1, 1)).toBe("D");
    expect(resultLetter(0, 3)).toBe("L");
  });
});
