"use client";

import { useEffect, useMemo, useState } from "react";

import { loadEntry } from "./entry-cache";
import { unpack } from "./packed";
import { nextChange, type PricePayload, type Purchases } from "./prices";

/** FPL's figures move every 15 minutes, and its own API is cached for five. */
const POLL_MS = 5 * 60_000;
const RETRY_MS = 60_000;
/** How long after a change to ask for the new prices. */
const SETTLE_MS = 60_000;

/**
 * Price figures: the last snapshot's at once, then FPL's own, kept fresh.
 *
 * A failed request keeps whatever is on screen and tries again in a minute.
 * Hidden tabs do not poll; coming back to one refreshes it if it is due.
 */
export function usePrices(fallback: PricePayload | null) {
  const [live, setLive] = useState<PricePayload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let due = 0;

    const arm = (delay: number) => {
      due = Date.now() + delay;
      clearTimeout(timer);
      timer = setTimeout(load, delay);
    };

    async function load() {
      // Left due, so the visibility listener picks it up.
      if (document.hidden) return;
      let delay = RETRY_MS;
      try {
        const response = await fetch("/api/prices", { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const payload = (await response.json()) as PricePayload;
        setLive(payload);
        setFailed(false);
        const change = nextChange(payload.deadlines, Date.now());
        delay = change === null ? POLL_MS : Math.min(POLL_MS, change + SETTLE_MS - Date.now());
      } catch {
        if (controller.signal.aborted) return;
        setFailed(true);
      }
      arm(delay);
    }

    const onVisibility = () => {
      if (!document.hidden && Date.now() >= due) arm(0);
    };

    arm(0);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const payload = live ?? fallback;
  const players = useMemo(() => (payload ? unpack(payload.players) : []), [payload]);
  const changes = useMemo(() => (payload?.changes ? unpack(payload.changes) : null), [payload]);

  return { payload, players, changes, live: live !== null, failed };
}

export type Team =
  | { status: "none" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; name: string | null; purchases: Purchases };

/** The connected team's players and what was paid for them. */
export function usePurchases(teamId: string | null): Team {
  const [result, setResult] = useState<{ id: string; team: Team } | null>(null);

  useEffect(() => {
    if (teamId === null) return;
    let current = true;
    const done = (team: Team) => current && setResult({ id: teamId, team });

    Promise.all([
      fetch(`/api/entry/${encodeURIComponent(teamId)}/purchases`).then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        return body as Purchases;
      }),
      loadEntry(teamId),
    ])
      .then(([purchases, entry]) => {
        const name = entry.ok ? ((entry.body as { entry?: { name?: string } }).entry?.name ?? null) : null;
        done({ status: "ok", name, purchases });
      })
      .catch((error: unknown) => {
        const message = error instanceof Error && !(error instanceof SyntaxError || error instanceof TypeError) ? error.message : "";
        done({ status: "error", message: message || "Could not load your team. Try again in a moment." });
      });

    return () => {
      current = false;
    };
  }, [teamId]);

  if (teamId === null) return { status: "none" };
  // An answer for a team since changed is not an answer.
  return result?.id === teamId ? result.team : { status: "loading" };
}
