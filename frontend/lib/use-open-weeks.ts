"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { loadCached } from "./entry-cache";
import { dropPassed, type HorizonWeek, passedWeeks, type WeeklyData } from "./open-weeks";
import { type Packed, unpack } from "./packed";
import { type Plan, rollPlan } from "./plan";
import type { PricePayload, PriceRow } from "./prices";
import { withLivePrices } from "./squad-now";
import type { Outlook } from "./transfer-outlook";
import type { Player, TickerCell } from "./types";

const NO_FIXTURES: Record<string, TickerCell[][]> = {};
// Read on every render, but nothing re-renders the page just because a deadline passed.
const subscribe = () => () => {};
const NO_ROWS: PriceRow[] = [];

/** FPL's prices as they are now, or nothing until (or unless) they arrive. */
function useLivePrices(): PriceRow[] {
  const [rows, setRows] = useState(NO_ROWS);
  useEffect(() => {
    let current = true;
    loadCached("/api/prices").then((loaded) => {
      // A failure leaves the prices the page was built with, a day old at most.
      if (current && loaded.ok) setRows(unpack((loaded.body as PricePayload).players));
    });
    return () => {
      current = false;
    };
  }, []);
  return rows;
}

/**
 * The page's gameweeks, and all that is listed by gameweek, from the first
 * whose deadline is still to come.
 *
 * The export names the next gameweek once a day, so for hours after a deadline
 * the page is built around one that has gone. The server cannot know the time
 * it is read, so it and the first render in the browser show the page as built.
 * Prices change between exports too, so current ones replace the built ones
 * once fetched.
 *
 * `roll` moves a saved plan on to the same gameweek (see rollPlan). It lives
 * here because it needs the projections for the weeks that are dropped.
 */
export function useOpenWeeks(
  packed: Packed<Player>,
  horizon: HorizonWeek[],
  outlook: Outlook,
  fixturesByTeam = NO_FIXTURES,
): WeeklyData<Player> & { roll: (plan: Plan) => Plan } {
  const passed = useSyncExternalStore(subscribe, () => passedWeeks(horizon, Date.now()), () => 0);
  const built = useMemo(() => unpack(packed), [packed]);
  const prices = useLivePrices();
  const players = useMemo(() => withLivePrices(built, prices), [built, prices]);
  return useMemo(() => {
    const byId = new Map(players.map((p) => [p.id, p]));
    const gameweeks = horizon.map((gw) => gw.id);
    return {
      ...dropPassed({ horizon, players, outlook, fixturesByTeam }, passed),
      roll: (plan: Plan) => rollPlan(plan, gameweeks, passed, byId),
    };
  }, [horizon, players, outlook, fixturesByTeam, passed]);
}
