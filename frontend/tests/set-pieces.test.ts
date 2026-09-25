import { describe, expect, it } from "vitest";

import { describeDuties, duties, listRoles, SET_PIECE_TAGS, type SetPieceTaker, setPieces } from "@/lib/set-pieces";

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
      "COR", // not "C", which cards use for the captain
    ]);
  });
});

describe("duties", () => {
  // Arsenal, as FPL lists them.
  const arsenal: SetPieceTaker[] = [
    { web_name: "Saka", team: "ARS", penalties_order: 1, direct_freekicks_order: 2, corners_and_indirect_freekicks_order: 2 },
    { web_name: "Gyökeres", team: "ARS", penalties_order: 2 },
    { web_name: "Ødegaard", team: "ARS", penalties_order: 3, direct_freekicks_order: 4 },
    { web_name: "Rice", team: "ARS", direct_freekicks_order: 1, corners_and_indirect_freekicks_order: 1 },
    { web_name: "Bruno G.", team: "ARS", penalties_order: 4, corners_and_indirect_freekicks_order: 4 },
    { web_name: "Palmer", team: "CHE", penalties_order: 1 },
  ];
  const [saka, gyokeres] = arsenal;

  it("names the next in line for a first-choice penalty taker, and groups matching places", () => {
    expect(describeDuties(duties(saka, arsenal))).toBe(
      "1st on penalties (Gyökeres next); 2nd on free kicks and corners, behind Rice",
    );
  });

  it("reads first-choice duties as one phrase", () => {
    expect(describeDuties(duties(arsenal[3], arsenal))).toBe("1st on free kicks and corners");
  });

  it("shows a second choice who is ahead of him", () => {
    expect(describeDuties(duties(gyokeres, arsenal))).toBe("2nd on penalties, behind Saka");
  });

  it("ignores places too far down the list to matter, and other clubs", () => {
    expect(duties(arsenal[4], arsenal)).toEqual([]);
    expect(duties(saka, arsenal).flatMap((d) => d.others)).not.toContain("Palmer");
  });
});
