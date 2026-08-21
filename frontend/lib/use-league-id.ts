"use client";

import { createLocalStore } from "./local-store";
import { isStoredId } from "./stored-id";

/**
 * The mini-league you were last looking at.
 *
 * Remembered so the page opens where you left it. Most managers care about one
 * league — the one with people they know in it — and picking it again every
 * visit is friction for no reason.
 */
const store = createLocalStore<string | null>("hightz.leagueId", null, isStoredId);

export const useLeagueId = store.use;

export function setLeagueId(id: string | null | ((current: string | null) => string | null)): void {
  const next = typeof id === "function" ? id(store.read()) : id;
  if (next === null) store.clear();
  else store.set(next);
}
