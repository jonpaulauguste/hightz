import { describe, expect, it } from "vitest";

import { lineName, placeSide, SMALLEST, type Spot, type View } from "@/lib/formation";
import type { Role } from "@/lib/types";

const SHAPES = [
  "4-2-3-1", "4-3-3", "3-4-2-1", "4-1-4-1", "3-1-4-2", "5-3-2", "4-4-2", "3-5-2", "5-4-1", "4-4-1-1", "3-4-1-2",
  "4-1-2-1-2", "4-2-2-2", "4-3-1-2", "4-3-2-1", "4-5-1", "3-4-3", "5-2-3", "5-2-1-2", "4-1-3-2", "3-5-1-1", "4-2-4",
];
const VIEWS: View[] = ["tall", "wide"];

/** Ids 1 to 11 in order: the keeper, then each line from the team's right. */
function linesOf(shape: string): number[][] {
  let next = 1;
  return [1, ...shape.split("-").map(Number)].map((n) => Array.from({ length: n }, () => next++));
}

const at = (spots: Spot[], id: number) => spots.find((s) => s.id === id)!;

/** Marker boxes on the smallest pitch each view is drawn at, in px. */
function boxes(spots: Spot[], view: View) {
  const { width, height, marker } = SMALLEST[view];
  return spots.map((s) => {
    const cx = (s.x / 100) * width;
    const cy = (s.y / 100) * height;
    return {
      id: s.id,
      left: cx - marker.width / 2,
      right: cx + marker.width / 2,
      top: cy - marker.height / 2,
      bottom: cy + marker.height / 2,
    };
  });
}

/** Pairs that overlap by more than `slack` px in both directions. */
function overlaps(spots: Spot[], view: View, slack: number) {
  const all = boxes(spots, view);
  return all.flatMap((a, i) =>
    all
      .slice(i + 1)
      .filter(
        (b) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > slack &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > slack,
      )
      .map((b) => `${a.id}/${b.id}`),
  );
}

describe("placeSide: which way each team faces", () => {
  const lines = linesOf("4-2-3-1"); // right-back 2, left-back 5, keeper 1, striker 11

  it("home attacks right, so its right-back is at the bottom", () => {
    const spots = placeSide(lines, "home", "wide");
    expect(at(spots, 1).x).toBeLessThan(at(spots, 11).x);
    expect(at(spots, 11).x).toBeLessThan(50);
    expect(at(spots, 2).y).toBeGreaterThan(at(spots, 5).y);
  });

  it("away attacks left, so its right-back is at the top", () => {
    const spots = placeSide(lines, "away", "wide");
    expect(at(spots, 1).x).toBeGreaterThan(at(spots, 11).x);
    expect(at(spots, 11).x).toBeGreaterThan(50);
    expect(at(spots, 2).y).toBeLessThan(at(spots, 5).y);
  });

  it("home attacks down a phone, so its right-back is screen left", () => {
    const spots = placeSide(lines, "home", "tall");
    expect(at(spots, 1).y).toBeLessThan(at(spots, 11).y);
    expect(at(spots, 11).y).toBeLessThan(50);
    expect(at(spots, 2).x).toBeLessThan(at(spots, 5).x);
  });

  it("away attacks up a phone, so its right-back is screen right", () => {
    const spots = placeSide(lines, "away", "tall");
    expect(at(spots, 1).y).toBeGreaterThan(at(spots, 11).y);
    expect(at(spots, 11).y).toBeGreaterThan(50);
    expect(at(spots, 2).x).toBeGreaterThan(at(spots, 5).x);
  });
});

describe.each(VIEWS)("placeSide: room for everyone (%s)", (view) => {
  it.each(SHAPES)("%s keeps both elevens on the pitch and off each other", (shape) => {
    const home = placeSide(linesOf(shape), "home", view);
    const away = placeSide(linesOf(shape).map((line) => line.map((id) => id + 100)), "away", view);
    const both = [...home, ...away];
    expect(both).toHaveLength(22);

    const { width, height } = SMALLEST[view];
    for (const box of boxes(both, view)) {
      expect(box.left, `left of ${box.id}`).toBeGreaterThanOrEqual(-0.5);
      expect(box.top, `top of ${box.id}`).toBeGreaterThanOrEqual(-0.5);
      expect(box.right, `right of ${box.id}`).toBeLessThanOrEqual(width + 0.5);
      expect(box.bottom, `bottom of ${box.id}`).toBeLessThanOrEqual(height + 0.5);
    }
    // The box fits the longest name in the league, so 4px is still clear air.
    expect(overlaps(both, view, 4)).toEqual([]);
  });

  it.each(SHAPES)("%s still fits with holding and attacking midfielders mixed", (shape) => {
    const roles = new Map<number, Role>(Array.from({ length: 11 }, (_, i) => [i + 1, i % 2 ? "DM" : "AM"]));
    expect(overlaps(placeSide(linesOf(shape), "home", view, roles), view, 4)).toEqual([]);
  });

  it.each(SHAPES)("%s keeps its lines in order, back to front", (shape) => {
    const lines = linesOf(shape);
    const spots = placeSide(lines, "home", view);
    const depth = (id: number) => (view === "wide" ? at(spots, id).x : at(spots, id).y);
    const means = lines.map((line) => line.reduce((sum, id) => sum + depth(id), 0) / line.length);
    expect(means).toEqual([...means].sort((a, b) => a - b));
  });
});

describe("placeSide: reads like a team", () => {
  const spread = (spots: Spot[], a: number, b: number) => Math.abs(at(spots, a).x - at(spots, b).x);

  it("keeps a double pivot narrower than the back four and the three ahead", () => {
    const spots = placeSide(linesOf("4-2-3-1"), "home", "tall");
    expect(spread(spots, 6, 7)).toBeLessThan(spread(spots, 8, 10));
    expect(spread(spots, 8, 10)).toBeLessThan(spread(spots, 2, 5));
  });

  it("pushes full-backs a touch higher than the centre-backs", () => {
    const spots = placeSide(linesOf("4-3-3"), "home", "tall");
    expect(at(spots, 2).y).toBeGreaterThan(at(spots, 3).y);
    expect(at(spots, 5).y).toBeGreaterThan(at(spots, 4).y);
  });

  it("spaces the lines evenly when there is depth to spare", () => {
    // No line of a 4-1-4-1 stands in front of the next, so nothing forces a tight gap.
    const spots = placeSide(linesOf("4-1-4-1"), "home", "wide");
    const keeperToDefence = at(spots, 3).x - at(spots, 1).x;
    const holderToMidfield = at(spots, 8).x - at(spots, 6).x;
    const midfieldToStriker = at(spots, 11).x - at(spots, 8).x;
    const gaps = [keeperToDefence, holderToMidfield, midfieldToStriker];
    expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.35);
    // And a 4-2-3-1's keeper gets more than the half marker interleaving allows.
    const other = placeSide(linesOf("4-2-3-1"), "home", "wide");
    const marker = (SMALLEST.wide.marker.width / SMALLEST.wide.width) * 100;
    expect(at(other, 3).x - at(other, 1).x).toBeGreaterThan(marker * 0.6);
  });

  it("drops a holding midfielder behind the man beside him", () => {
    const roles = new Map<number, Role>([[6, "DM"], [7, "CM"]]);
    const spots = placeSide(linesOf("4-2-3-1"), "home", "tall", roles);
    expect(at(spots, 6).y).toBeLessThan(at(spots, 7).y);
  });
});

describe("placeSide: odd input", () => {
  it("draws nothing for no lines", () => {
    expect(placeSide([], "home", "tall")).toEqual([]);
  });

  it("skips an empty line", () => {
    expect(placeSide([[1], [], [2, 3]], "home", "wide").map((s) => s.id)).toEqual([1, 2, 3]);
  });

  it("puts a lone line somewhere real", () => {
    const [spot] = placeSide([[1]], "home", "wide");
    expect(Number.isFinite(spot.x) && Number.isFinite(spot.y)).toBe(true);
  });

  it.each(["6-3-1", "3-6-1", "1-1-1-1-1-1-4", "10"])("keeps %s on the pitch", (shape) => {
    for (const view of VIEWS) {
      const spots = placeSide(linesOf(shape), "away", view);
      expect(spots).toHaveLength(shape.split("-").reduce((sum, n) => sum + Number(n), 1));
      for (const spot of spots) {
        for (const value of [spot.x, spot.y]) {
          expect(value).toBeGreaterThan(0);
          expect(value).toBeLessThan(100);
        }
      }
    }
  });
});

describe("lineName", () => {
  it("names each line of a 4-2-3-1", () => {
    expect([0, 1, 2, 3, 4].map((i) => lineName(i, 5))).toEqual([
      "Goalkeeper", "Defence", "Deep midfield", "Attacking midfield", "Attack",
    ]);
  });

  it("names a lone midfield line, and the middle of three", () => {
    expect(lineName(2, 4)).toBe("Midfield");
    expect([2, 3, 4].map((i) => lineName(i, 6))).toEqual(["Deep midfield", "Midfield", "Attacking midfield"]);
  });
});
