"use client";

import { useSyncExternalStore } from "react";

/**
 * localStorage, minus the throwing.
 *
 * Safari with "block all cookies", some embedded browsers and a full quota all
 * make storage calls throw. Reads then see nothing and writes are kept in
 * memory for this page's lifetime, so the feature still works until a reload
 * instead of crashing the page.
 */
const memory = new Map<string, string>();

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function storageSet(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Kept in memory above.
  }
}

function storageRemove(key: string): void {
  memory.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing stored, nothing to remove.
  }
}

/**
 * A typed value backed by localStorage, exposed as a React external store.
 *
 * Reading localStorage into state inside an effect is the obvious approach and
 * the wrong one: it renders once with the wrong value, then again with the
 * right one. `useSyncExternalStore` exists for precisely this — a value that
 * lives outside React and that React needs to read consistently.
 *
 * Two details that matter:
 *
 * - **The snapshot is cached.** `getSnapshot` must return an identical
 *   reference while the underlying value is unchanged, or React re-renders
 *   forever. Parsing JSON on every call would return a fresh object each time,
 *   so the parsed value is memoised against the raw string.
 * - **The server snapshot is the fallback.** There is no localStorage on the
 *   server, so SSR and hydration both render the fallback and React swaps in
 *   the real value immediately after. That is the supported path, and it is
 *   why this does not produce a hydration mismatch.
 */
export function createLocalStore<T>(key: string, fallback: T, validate?: (value: unknown) => value is T) {
  const listeners = new Set<() => void>();

  let cachedRaw: string | null = null;
  let cachedValue: T = fallback;
  let initialised = false;

  function getSnapshot(): T {
    const raw = storageGet(key);

    if (initialised && raw === cachedRaw) return cachedValue;

    cachedRaw = raw;
    initialised = true;

    if (raw === null) {
      cachedValue = fallback;
      return cachedValue;
    }

    try {
      const parsed: unknown = JSON.parse(raw);

      // localStorage is writable by anyone at the keyboard and survives
      // across releases, so what comes back is untrusted input rather than
      // the type it was written as. Anything that fails the check is
      // discarded instead of being cast and passed on.
      if (validate && !validate(parsed)) throw new TypeError("rejected stored value");

      cachedValue = parsed as T;
    } catch {
      // A corrupted entry costs the user their saved value, not a crash.
      cachedValue = fallback;
      storageRemove(key);
      cachedRaw = null;
    }

    return cachedValue;
  }

  const getServerSnapshot = (): T => fallback;

  function notify() {
    for (const listener of listeners) listener();
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    // Same-tab writes do not fire `storage`; cross-tab writes do.
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  }

  function set(value: T): void {
    storageSet(key, JSON.stringify(value));
    notify();
  }

  function clear(): void {
    storageRemove(key);
    notify();
  }

  function use(): T {
    return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  }

  /**
   * Read the value outside React.
   *
   * For event handlers and callbacks that need the current value without
   * subscribing to it. Browser only — there is no localStorage on the server.
   */
  function read(): T {
    return typeof window === "undefined" ? fallback : getSnapshot();
  }

  return { use, read, set, clear };
}
