/**
 * One request for a team's entry, however many components want it.
 *
 * My team shows the summary and the league picker side by side, and both
 * need /api/entry/{id}. They share one in-flight request and its answer for a
 * minute. A failure is not remembered, so "Try again" really tries again.
 */

export type EntryResult = { ok: true; body: unknown } | { ok: false; message: string };

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; promise: Promise<EntryResult> }>();

export function loadEntry(teamId: string): Promise<EntryResult> {
  const hit = cache.get(teamId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;

  const promise = fetch(`/api/entry/${encodeURIComponent(teamId)}`)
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
      if (!result.ok) cache.delete(teamId);
      return result;
    });

  cache.set(teamId, { at: Date.now(), promise });
  return promise;
}
