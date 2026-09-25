import { describe, expect, it } from "vitest";

import { listRoles, SET_PIECE_TAGS, setPieces } from "@/lib/set-pieces";

describe("setPieces", () => {
  it("lists first-choice duties only, penalties first", () => {
    // Groß: first choice for all three.
    expect(setPieces({ penalties_order: 1, direct_freekicks_order: 1, corners_and_indirect_freekicks_order: 1 })).toEqual([
      "penalties",
      "free kicks",
      "corners",
    ]);
    // Palmer: penalties, and second choice for free kicks, which doesn't count.
    expect(setPieces({ penalties_order: 1, direct_freekicks_order: 2 })).toEqual(["penalties"]);
    expect(setPieces({})).toEqual([]);
  });

  it("reads as a sentence and as tags", () => {
    expect(listRoles(["penalties", "free kicks", "corners"])).toBe("penalties, free kicks and corners");
    expect(listRoles(["penalties", "corners"])).toBe("penalties and corners");
    expect(["penalties", "free kicks", "corners"].map((r) => SET_PIECE_TAGS[r as keyof typeof SET_PIECE_TAGS].tag)).toEqual([
      "P",
      "FK",
      "C",
    ]);
  });
});
