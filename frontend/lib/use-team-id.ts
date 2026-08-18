"use client";

import { useSyncExternalStore } from "react";

/**
 * The connected FPL team ID, stored in localStorage.
 *
 * Modelled as an external store rather than state seeded by an effect. Reading
 * localStorage into state on mount causes a cascading render, and this way the
 * value also stays in sync across browser tabs for free.
 *
 * The ID is not a secret, but it is personal. Keeping it client-side means
 * Hightz has no accounts, no database, and nothing of a reader's to leak.
 */

const STORAGE_KEY = "hightz.teamId";

// Same-tab writes do not fire a `storage` event, so subscribers are notified
// directly. Cross-tab writes come through `storage`.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

const getSnapshot = (): string | null => window.localStorage.getItem(STORAGE_KEY);

// There is no team ID on the server: it lives only in the reader's browser.
const getServerSnapshot = (): string | null => null;

export function useTeamId(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function setTeamId(id: string | null): void {
  if (id === null) {
    window.localStorage.removeItem(STORAGE_KEY);
  } else {
    window.localStorage.setItem(STORAGE_KEY, id);
  }
  for (const listener of listeners) listener();
}
