import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonError, jsonSuccess, LIVE_CACHE_SECONDS, upstreamFailure } from "@/lib/fpl-proxy";
import type { LiveFixture } from "@/lib/live";
import {
  LIVE_MS,
  WAITING_MS,
  currentGameweek,
  fixturesPhase,
  initialPoll,
  nextDelay,
  pollReducer,
  type PollState,
} from "@/lib/live-poll";
import { createLocalStore } from "@/lib/local-store";
import type { Gameweek } from "@/lib/types";

const fixture = (started: boolean, finished: boolean): LiveFixture => ({
  id: 1,
  teamH: 1,
  teamA: 2,
  started,
  finished,
  minutes: 0,
  scoreH: null,
  scoreA: null,
});

type Payload = { fixtures: LiveFixture[] };
const fixturesOf = (data: Payload) => data.fixtures;

describe("live polling", () => {
  it("keeps the last good data when a poll fails", () => {
    const good: Payload = { fixtures: [fixture(true, false)] };
    let state: PollState<Payload> = pollReducer(initialPoll<Payload>(), { type: "ok", data: good });
    state = pollReducer(state, { type: "fail", message: "nope" });

    expect(state.data).toBe(good);
    expect(state.error).toBe("nope");
    expect(state.failures).toBe(1);
  });

  it("clears the error and the count on the next success", () => {
    let state = pollReducer(initialPoll<Payload>(), { type: "fail", message: "nope" });
    state = pollReducer(state, { type: "ok", data: { fixtures: [] } });
    expect(state).toEqual({ data: { fixtures: [] }, error: null, failures: 0 });
  });

  it("backs off after failures, capped", () => {
    const after = (failures: number) =>
      nextDelay({ data: null, error: "x", failures }, fixturesOf);
    expect(after(1)).toBe(15_000);
    expect(after(2)).toBe(30_000);
    expect(after(3)).toBe(60_000);
    expect(after(10)).toBe(120_000);
  });

  it("keeps polling a failed live gameweek instead of stopping", () => {
    const state: PollState<Payload> = { data: { fixtures: [fixture(true, false)] }, error: "x", failures: 1 };
    expect(nextDelay(state, fixturesOf)).not.toBeNull();
  });

  it("polls every minute during a match, slowly before kickoff, and stops when done", () => {
    const ok = (fixtures: LiveFixture[]): PollState<Payload> => ({ data: { fixtures }, error: null, failures: 0 });
    expect(nextDelay(ok([fixture(true, false), fixture(false, false)]), fixturesOf)).toBe(LIVE_MS);
    expect(nextDelay(ok([fixture(true, true), fixture(false, false)]), fixturesOf)).toBe(WAITING_MS);
    expect(nextDelay(ok([fixture(true, true)]), fixturesOf)).toBeNull();
    expect(fixturesPhase([])).toBe("done");
  });

  it("finds the gameweek whose deadline has most recently passed", () => {
    const gws = [
      { id: 1, deadline_time: "2026-08-15T10:00:00Z" },
      { id: 2, deadline_time: "2026-08-22T10:00:00Z" },
    ] as Gameweek[];
    expect(currentGameweek(gws, Date.parse("2026-08-01T00:00:00Z"))).toBeNull();
    expect(currentGameweek(gws, Date.parse("2026-08-20T00:00:00Z"))?.id).toBe(1);
    expect(currentGameweek(gws, Date.parse("2026-09-01T00:00:00Z"))?.id).toBe(2);
  });
});

describe("proxy responses", () => {
  it("never lets the CDN cache an error", () => {
    expect(jsonError("bad", 502).headers.get("Cache-Control")).toBe("no-store");
  });

  it("serves live data with a plain expiry, no stale-while-revalidate", () => {
    const header = jsonSuccess({}, LIVE_CACHE_SECONDS).headers.get("Cache-Control") ?? "";
    expect(header).toContain(`s-maxage=${LIVE_CACHE_SECONDS}`);
    expect(header).not.toContain("stale-while-revalidate");
  });

  it("keeps stale-while-revalidate for slow-moving data", () => {
    expect(jsonSuccess({}).headers.get("Cache-Control")).toContain("stale-while-revalidate");
  });

  it("explains an HTML maintenance page rather than blaming the network", async () => {
    const response = upstreamFailure(new SyntaxError("Unexpected token <"));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/updating/);
  });

  it("names a timeout as a timeout", async () => {
    const timeout = Object.assign(new Error("t"), { name: "TimeoutError" });
    const response = upstreamFailure(timeout);
    expect(response.status).toBe(504);
    expect((await response.json()).error).toMatch(/too long/);
  });
});

describe("local store with storage that throws", () => {
  beforeEach(() => {
    const throwing = {
      getItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      removeItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
    };
    vi.stubGlobal("window", {
      localStorage: throwing,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the fallback instead of throwing", () => {
    const store = createLocalStore("hz-test-read", "fallback");
    expect(store.read()).toBe("fallback");
  });

  it("keeps a write in memory for the rest of the visit", () => {
    const store = createLocalStore<string | null>("hz-test-write", null);
    expect(() => store.set("12345")).not.toThrow();
    expect(store.read()).toBe("12345");
    store.clear();
    expect(store.read()).toBeNull();
  });
});
