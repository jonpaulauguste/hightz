"use client";

import { useEffect, useState } from "react";

import type { NowPayload } from "./season";

/**
 * This season's live numbers, fetched once on mount.
 *
 * Returns null until it arrives — and stays null if it fails, which is the
 * point: every page that uses this renders correctly from the static export
 * first, and the live data is a correction, never a dependency. A visitor with
 * a dead connection sees numbers from the last pipeline run rather than an
 * error where the page should be.
 */
export function useNow(refreshMs = 0): NowPayload | null {
  const [now, setNow] = useState<NowPayload | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/now", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: NowPayload | null) => {
        if (body) setNow(body);
      })
      .catch(() => {
        // Silence is deliberate. The page already has numbers to show.
      });

    return () => controller.abort();
  }, [tick]);

  const live = refreshMs > 0 && now?.fixtures.some((f) => f.started && !f.finished);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setTick((n) => n + 1), refreshMs);
    return () => clearInterval(timer);
  }, [live, refreshMs]);

  return now;
}
