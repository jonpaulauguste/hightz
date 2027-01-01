import { afterEach, describe, expect, it, vi } from "vitest";

import { loadCached } from "@/lib/entry-cache";

describe("loadCached", () => {
  afterEach(() => vi.unstubAllGlobals());

  const counted = () => {
    const fetch = vi.fn(async () => Response.json({}));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("keeps an answer for a minute", async () => {
    const fetch = counted();
    await loadCached("/kept");
    await loadCached("/kept");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("can share a request in flight without keeping its answer", async () => {
    const fetch = counted();
    await Promise.all([loadCached("/shared", 0), loadCached("/shared", 0)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    // Asked again, as by a button press: it really asks.
    await loadCached("/shared", 0);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
