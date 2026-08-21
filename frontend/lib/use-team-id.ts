"use client";

import { createLocalStore } from "./local-store";
import { isStoredId } from "./stored-id";

/**
 * The connected FPL team ID.
 *
 * The ID is not a secret, but it is personal. Keeping it in the browser means
 * Hightz has no accounts, no database, and nothing of a reader's to leak.
 */
const store = createLocalStore<string | null>("hightz.teamId", null, isStoredId);

export const useTeamId = store.use;

export function setTeamId(id: string | null): void {
  if (id === null) store.clear();
  else store.set(id);
}
