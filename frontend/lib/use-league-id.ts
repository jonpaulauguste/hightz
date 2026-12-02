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

export type LeagueKind = "classic" | "h2h";

/**
 * Whether the remembered league is a classic or a head-to-head one. They are
 * separate tables with separate IDs on FPL, so the ID alone is not enough.
 */
const kindStore = createLocalStore<LeagueKind>(
  "hightz.leagueKind",
  "classic",
  (value): value is LeagueKind => value === "classic" || value === "h2h",
);

export const useLeagueKind = kindStore.use;

export function setLeagueKind(kind: LeagueKind): void {
  kindStore.set(kind);
}
