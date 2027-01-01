/**
 * One request per address, however many components want it.
 *
 * My team shows the summary, the league picker and the transfer suggestions
 * side by side, and they ask for the same things. They share one in-flight
 * request and, unless told otherwise, its answer for a minute. A failure is
 * not remembered, so "Try again" really tries again.
 */

export type EntryResult = { ok: true; body: unknown } | { ok: false; message: string };

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; done: boolean; promise: Promise<EntryResult> }>();

/** @param ttl How long a finished answer is reused; 0 only shares a request in flight. */
export function loadCached(url: string, ttl = TTL_MS): Promise<EntryResult> {
  const hit = cache.get(url);
  if (hit && (!hit.done || Date.now() - hit.at < ttl)) return hit.promise;

  const promise = fetch(url)
    .then(async (response): Promise<EntryResult> => {
      let body: { error?: string } | null = null;
      try {
        body = await response.json();
      } catch {
        // Not our JSON: the platform's own error page.
      }
      if (!response.ok || body === null) {
        return { ok: false, message: body?.error ?? "Something went wrong." };
      }
      return { ok: true, body };
    })
    .catch(
      (): EntryResult => ({
        ok: false,
        message: "Could not reach the server. Check your connection and try again.",
      }),
    )
    .then((result) => {
      if (!result.ok) cache.delete(url);
      else entry.done = true;
      return result;
    });

  const entry = { at: Date.now(), done: false, promise };
  cache.set(url, entry);
  return promise;
}

/** A team's profile and season history. */
export function loadEntry(teamId: string): Promise<EntryResult> {
  return loadCached(`/api/entry/${encodeURIComponent(teamId)}`);
}
