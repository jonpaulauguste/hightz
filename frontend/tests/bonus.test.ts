import { describe, expect, it } from "vitest";

import { bonusForFixture, pendingBonus } from "@/lib/bonus";

const bps = (pairs: Array<[number, number]>) =>
  pairs.map(([element, value]) => ({ element, value }));

describe("bonusForFixture", () => {
  it("awards 3, 2 and 1 when nobody ties", () => {
    const awarded = bonusForFixture(bps([[1, 30], [2, 25], [3, 20], [4, 10]]));

    expect([...awarded]).toEqual([[1, 3], [2, 2], [3, 1]]);
  });

  it("gives both players 3 when two tie for top, and 1 to the next", () => {
    // The rule people get wrong: the tied pair consumes two ranks, so the
    // third-placed player skips the 2 entirely.
    const awarded = bonusForFixture(bps([[1, 30], [2, 30], [3, 25]]));

    expect(awarded.get(1)).toBe(3);
    expect(awarded.get(2)).toBe(3);
    expect(awarded.get(3)).toBe(1);
  });

  it("gives all three 3 when three tie for top, and nothing to anyone else", () => {
    const awarded = bonusForFixture(bps([[1, 30], [2, 30], [3, 30], [4, 25]]));

    expect(awarded.get(3)).toBe(3);
    expect(awarded.has(4)).toBe(false);
  });

  it("gives both players 2 when two tie for second, and awards no 1", () => {
    const awarded = bonusForFixture(bps([[1, 40], [2, 30], [3, 30], [4, 20]]));

    expect([...awarded]).toEqual([[1, 3], [2, 2], [3, 2]]);
    expect(awarded.has(4)).toBe(false);
  });

  it("gives both players 1 when two tie for third", () => {
    const awarded = bonusForFixture(bps([[1, 40], [2, 30], [3, 20], [4, 20]]));

    expect(awarded.get(3)).toBe(1);
    expect(awarded.get(4)).toBe(1);
  });

  it("handles a fixture where nobody has registered any BPS", () => {
    expect([...bonusForFixture([])]).toEqual([]);
  });

  it("does not care what order the entries arrive in", () => {
    const ascending = bonusForFixture(bps([[3, 20], [2, 25], [1, 30]]));
    const descending = bonusForFixture(bps([[1, 30], [2, 25], [3, 20]]));

    expect([...ascending].sort()).toEqual([...descending].sort());
  });

  it("still ranks correctly when BPS is negative", () => {
    const awarded = bonusForFixture(bps([[1, 5], [2, -3], [3, -10]]));

    expect(awarded.get(1)).toBe(3);
    expect(awarded.get(3)).toBe(1);
  });
});

describe("pendingBonus", () => {
  const fixture = (id: number, overrides: Record<string, unknown> = {}) => ({
    id,
    started: true,
    finished: false,
    stats: [{ identifier: "bps", h: bps([[1, 30]]), a: bps([[2, 25], [3, 20]]) }],
    ...overrides,
  });

  it("estimates bonus across both teams in a fixture", () => {
    const { provisional, pending } = pendingBonus([fixture(1)]);

    expect(provisional.get(1)).toBe(3);
    expect(provisional.get(2)).toBe(2);
    expect(pending.has(1)).toBe(true);
  });

  it("skips a fixture that has not kicked off", () => {
    const { provisional } = pendingBonus([fixture(1, { started: false })]);

    expect(provisional.size).toBe(0);
  });

  it("stops estimating once the real bonus is published", () => {
    // Critical: live total_points already contains published bonus, so an
    // estimate added on top would count those points twice.
    const published = fixture(1, {
      finished: true,
      stats: [
        { identifier: "bps", h: bps([[1, 30]]), a: bps([[2, 25]]) },
        { identifier: "bonus", h: bps([[1, 3]]), a: bps([[2, 2]]) },
      ],
    });

    const { provisional, pending } = pendingBonus([published]);

    expect(provisional.size).toBe(0);
    expect(pending.size).toBe(0);
  });

  it("keeps estimating when the bonus stat exists but is still empty", () => {
    const empty = fixture(1, {
      stats: [
        { identifier: "bps", h: bps([[1, 30]]), a: [] },
        { identifier: "bonus", h: [], a: [] },
      ],
    });

    expect(pendingBonus([empty]).provisional.get(1)).toBe(3);
  });

  it("survives a fixture with no stats at all", () => {
    expect(pendingBonus([fixture(1, { stats: undefined })]).provisional.size).toBe(0);
  });
});
