"use client";

import { useMemo, useSyncExternalStore } from "react";

import { dropPassed, type HorizonWeek, passedWeeks, type WeeklyData } from "./open-weeks";
import { type Packed, unpack } from "./packed";
import type { Outlook } from "./transfer-outlook";
import type { TickerCell } from "./types";

const NO_FIXTURES: Record<string, TickerCell[][]> = {};
// Read on every render, but nothing re-renders the page just because a deadline passed.
const subscribe = () => () => {};

/**
 * The page's gameweeks, and all that is listed by gameweek, from the first
 * whose deadline is still to come.
 *
 * The export names the next gameweek once a day, so for hours after a deadline
 * the page is built around one that has gone. The server cannot know the time
 * it is read, so it and the first render in the browser show the page as built.
 */
export function useOpenWeeks<P extends { proj?: number[] }>(
  packed: Packed<P>,
  horizon: HorizonWeek[],
  outlook: Outlook,
  fixturesByTeam = NO_FIXTURES,
): WeeklyData<P> {
  const passed = useSyncExternalStore(subscribe, () => passedWeeks(horizon, Date.now()), () => 0);
  const players = useMemo(() => unpack(packed), [packed]);
  return useMemo(
    () => dropPassed({ horizon, players, outlook, fixturesByTeam }, passed),
    [horizon, players, outlook, fixturesByTeam, passed],
  );
}
