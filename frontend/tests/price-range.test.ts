import { describe, expect, it } from "vitest";

import { priceCap, priceRange } from "@/lib/price-range";

const at = (...prices: number[]) => prices.map((price) => ({ price }));

describe("priceRange", () => {
  it("runs from the cheapest player to the dearest", () => {
    expect(priceRange(at(5.5, 14.9, 4.1))).toEqual({ min: 4.1, max: 14.9 });
  });

  it("has no width when everyone costs the same", () => {
    expect(priceRange(at(4.5, 4.5))).toEqual({ min: 4.5, max: 4.5 });
  });

  it("is null when there is nobody to price", () => {
    expect(priceRange([])).toBeNull();
  });
});

describe("priceCap", () => {
  const range = { min: 4, max: 6.5 };

  it("keeps a limit that is inside the range", () => {
    expect(priceCap(5.2, range)).toBe(5.2);
  });

  it("stops at the dearest player when the limit is above him, or there is none", () => {
    expect(priceCap(9, range)).toBe(6.5);
    expect(priceCap(Infinity, range)).toBe(6.5);
  });

  it("stops at the cheapest player when the limit is below him, so the list is never emptied", () => {
    expect(priceCap(3.8, range)).toBe(4);
  });

  it("leaves the limit alone when there is no range", () => {
    expect(priceCap(5, null)).toBe(5);
  });
});
