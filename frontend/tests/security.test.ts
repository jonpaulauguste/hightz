import { beforeEach, describe, expect, it, vi } from "vitest";

import { COST, parseId, rateLimit } from "@/lib/fpl-proxy";
import { isStoredId } from "@/lib/stored-id";

describe("parseId", () => {
  it("accepts a plain positive integer", () => {
    expect(parseId("1234567")).toBe(1234567);
  });

  it.each([
    ["path traversal", "../../etc"],
    ["encoded traversal", "..%2Fadmin"],
    ["a query string", "1?x=2"],
    ["scientific notation", "1e3"],
    ["a negative", "-1"],
    ["zero", "0"],
    ["whitespace", " 1 "],
    ["a decimal", "1.5"],
    ["empty", ""],
    ["undefined", undefined],
  ])("rejects %s", (_label, input) => {
    // These would otherwise be interpolated into an upstream URL, which is
    // what turns a proxy into a request-forgery gadget.
    expect(parseId(input as string | undefined)).toBeNull();
  });

  it("rejects an id too long to be real", () => {
    expect(parseId("1".repeat(13))).toBeNull();
  });
});

describe("rateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-22T12:00:00Z"));
  });

  const key = () => `test-${Math.random()}`;

  it("lets an ordinary amount of clicking through", () => {
    const ip = key();
    for (let i = 0; i < 30; i++) expect(rateLimit(ip, COST.cheap)).toBe(true);
  });

  it("charges an expensive route more than a cheap one", () => {
    // The whole point: a mini-league table is up to fifty upstream calls, so
    // it must not cost the same as loading a page.
    expect(COST.league).toBeGreaterThan(COST.cheap);
  });

  it("cuts off a script hammering the expensive route", () => {
    const ip = key();
    let allowed = 0;
    for (let i = 0; i < 20; i++) if (rateLimit(ip, COST.league)) allowed += 1;

    expect(allowed).toBeLessThan(5);
  });

  it("keeps one caller's budget separate from another's", () => {
    const noisy = key();
    for (let i = 0; i < 40; i++) rateLimit(noisy, COST.league);

    expect(rateLimit(key(), COST.cheap)).toBe(true);
  });

  it("refills once the window has passed", () => {
    const ip = key();
    for (let i = 0; i < 40; i++) rateLimit(ip, COST.league);
    expect(rateLimit(ip, COST.league)).toBe(false);

    vi.advanceTimersByTime(61_000);
    expect(rateLimit(ip, COST.league)).toBe(true);
  });

  it("does not let one oversized request lock the window out", () => {
    const ip = key();
    // A cost above the whole budget is refused, but must not bank a debt that
    // blocks the next legitimate request.
    expect(rateLimit(ip, 1000)).toBe(false);
    expect(rateLimit(ip, COST.cheap)).toBe(true);
  });
});

describe("isStoredId", () => {
  it("accepts a stored team id", () => {
    expect(isStoredId("1234567")).toBe(true);
  });

  it("accepts nothing stored", () => {
    expect(isStoredId(null)).toBe(true);
  });

  it.each([
    ["an object", { id: 1 }],
    ["an array", ["1"]],
    ["a number", 1234],
    ["a path", "../secrets"],
    ["a script", "<script>alert(1)</script>"],
    ["a template injection", "${process.env}"],
  ])("rejects %s written into localStorage by hand", (_label, value) => {
    expect(isStoredId(value)).toBe(false);
  });
});
