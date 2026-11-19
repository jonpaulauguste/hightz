"use client";

import { useCallback, useEffect, useReducer } from "react";

import type { LiveFixture } from "./live";
import type { Gameweek } from "./types";

/**
 * Polling for the live views (your gameweek, a mini-league table).
 *
 * Three rules the old per-component polling got wrong:
 *
 * - **A failed poll keeps the last good data.** One dropped request mid-match
 *   used to replace the table with an error, which also stopped the polling
 *   for good. Now the data stays and a quiet "retrying" note appears.
 * - **Polling starts before kickoff.** A page opened at 2:55 used to sit on
 *   pre-match zeros forever. While any fixture is still to start, it checks
 *   back every few minutes, and every minute once one is under way.
 * - **Hidden tabs do not poll.** Coming back to the tab refreshes at once.
 */

/** Every minute while a match is on. */
export const LIVE_MS = 60_000;
/** Every five minutes while fixtures are still to start, to catch kickoff. */
export const WAITING_MS = 5 * 60_000;
/** Retry after a failure: 15s, 30s, 60s, then every two minutes. */
const RETRY_BASE_MS = 15_000;
const RETRY_MAX_MS = 2 * 60_000;

export interface PollState<T> {
  data: T | null;
  error: string | null;
  failures: number;
}

export type PollEvent<T> =
  | { type: "ok"; data: T }
  | { type: "fail"; message: string }
  | { type: "reset" };

export function initialPoll<T>(): PollState<T> {
  return { data: null, error: null, failures: 0 };
}

export function pollReducer<T>(state: PollState<T>, event: PollEvent<T>): PollState<T> {
  switch (event.type) {
    case "ok":
      return { data: event.data, error: null, failures: 0 };
    case "fail":
      // Keep whatever was last good; only the error and the count change.
      return { data: state.data, error: event.message, failures: state.failures + 1 };
    case "reset":
      return initialPoll<T>();
  }
}

/** Whether a gameweek still has football to come or in progress. */
export function fixturesPhase(fixtures: LiveFixture[]): "live" | "waiting" | "done" {
  if (fixtures.some((f) => f.started && !f.finished)) return "live";
  if (fixtures.some((f) => !f.started)) return "waiting";
  return "done";
}

/**
 * How long until the next poll, or null to stop.
 *
 * Failures back off whether or not there is data. A gameweek that is over
 * stops polling once it has loaded cleanly.
 */
export function nextDelay<T>(state: PollState<T>, fixturesOf: (data: T) => LiveFixture[]): number | null {
  if (state.failures > 0) {
    return Math.min(RETRY_BASE_MS * 2 ** (state.failures - 1), RETRY_MAX_MS);
  }
  if (state.data === null) return null;
  const phase = fixturesPhase(fixturesOf(state.data));
  if (phase === "live") return LIVE_MS;
  if (phase === "waiting") return WAITING_MS;
  return null;
}

/** The gameweek in progress, from deadlines rather than a possibly stale flag. */
export function currentGameweek(gameweeks: Gameweek[], now = Date.now()): Gameweek | null {
  const passed = gameweeks.filter((gw) => Date.parse(gw.deadline_time) <= now);
  return passed.length > 0 ? passed[passed.length - 1] : null;
}

/**
 * Fetch `url` and keep it fresh while there is football on.
 *
 * Pass null to fetch nothing (no team ID yet, season not started). Changing
 * the URL starts from a clean slate.
 */
export function useLivePoll<T extends { fixtures: LiveFixture[] }>(url: string | null, fallbackError: string) {
  const [state, dispatch] = useReducer(pollReducer<T>, undefined, initialPoll<T>);
  const [nonce, bump] = useReducer((n: number) => n + 1, 0);

  // A new URL is a new question; do not show the old answer under it.
  useEffect(() => {
    dispatch({ type: "reset" });
  }, [url]);

  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();

    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        let body: { error?: string } | null = null;
        try {
          body = await response.json();
        } catch {
          // A non-JSON body is the platform's error page, not ours.
        }
        if (!response.ok || body === null) {
          dispatch({ type: "fail", message: body?.error ?? fallbackError });
          return;
        }
        dispatch({ type: "ok", data: body as unknown as T });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        dispatch({ type: "fail", message: "Could not reach the server." });
      });

    return () => controller.abort();
  }, [url, nonce, fallbackError]);

  // Schedule the next poll from whatever the last one produced.
  const delay = nextDelay(state, (data) => data.fixtures);
  useEffect(() => {
    if (url === null || delay === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let due = Date.now() + delay;

    const arm = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(bump, Math.max(0, due - Date.now()));
    };
    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer);
      } else if (Date.now() >= due) {
        due = Date.now();
        bump();
      } else {
        arm();
      }
    };

    arm();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [url, delay, state]);

  const refresh = useCallback(() => bump(), []);
  const live = state.data !== null && fixturesPhase(state.data.fixtures) === "live";

  return { ...state, live, refresh };
}
