/**
 * Server-side proxy helpers for the official FPL API.
 *
 * Why this exists at all: the FPL API returns no `Access-Control-Allow-*`
 * headers, so a browser cannot call it directly. Anything per-user — your team,
 * your mini-leagues — has to go through a server. On Vercel Hobby that is a
 * Route Handler, which is free, serverless, and starts in milliseconds.
 *
 * Three rules every handler here follows:
 *
 * 1. **Validate before interpolating.** An id that is not a plain positive
 *    integer never reaches a URL. Without this the handler is a server-side
 *    request forgery: `/api/entry/..%2F..%2Fsomething-else`.
 * 2. **Cache.** The upstream sends `max-age=300`; matching it protects both
 *    this service and theirs.
 * 3. **Rate limit per IP.** This proxy makes requests in our name, so one
 *    abusive visitor is our problem, not theirs.
 */

const FPL_BASE = "https://fantasy.premierleague.com/api";

const UPSTREAM_TIMEOUT_MS = 10_000;
export const CACHE_SECONDS = 300;

// How long our own response may be reused by the CDN. Long enough that a
// crowd watching the same league shares one upstream request, short enough
// that a goal shows up while people care. Live responses carry no
// stale-while-revalidate (see jsonSuccess), so this is the worst case.
export const LIVE_CACHE_SECONDS = 20;

/** Pass as `revalidate` to skip Next's data cache — see fetchUpstream. */
export const LIVE = 0;

/*
 * Rate limiting is priced by what a request costs *us*, not by how many
 * requests it is.
 *
 * These handlers call the FPL API in our name, and they do not all cost the
 * same. Loading a page is two upstream calls; scoring a mini-league is one per
 * manager, up to fifty. A flat "thirty requests a minute" therefore permits
 * thirty requests or fifteen hundred upstream calls depending on which URL is
 * chosen, which is not a limit so much as a suggestion.
 *
 * So each route declares its cost and spends from one budget.
 */
const RATE_LIMIT_BUDGET = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;

/** What a handler spends. Roughly the number of upstream calls it makes. */
export const COST = {
  /** A page-load request: one or two upstream calls. */
  cheap: 2,
  /** A mini-league table: one call per manager, capped at fifty. */
  league: 20,
} as const;

/**
 * Parse a path segment as a positive integer id.
 *
 * Returns null for anything else, including "1e3", "01 " and "-1", so the
 * caller can reject rather than guess.
 */
export function parseId(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,12}$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/*
 * In-memory rate limiting.
 *
 * Honest about its limits: serverless instances do not share memory, so this
 * caps abuse per instance rather than globally. That is enough to stop a naive
 * loop and costs nothing. A real limit needs shared state (Upstash, Vercel KV),
 * which is worth adding only once this is public.
 */
const hits = new Map<string, { spent: number; resetAt: number }>();

/**
 * Spend `cost` against a key's budget.
 *
 * @returns false when the budget is exhausted, and the caller should 429.
 */
export function rateLimit(key: string, cost: number = COST.cheap): boolean {
  const now = Date.now();
  const entry = hits.get(key);

  if (!entry || now > entry.resetAt) {
    // Refuse an over-budget request without recording it. Banking the spend
    // here would lock the key out for the rest of the window on the strength
    // of a request that was never served.
    if (cost > RATE_LIMIT_BUDGET) return false;

    hits.set(key, { spent: cost, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }

  // Checked before spending, so one oversized request cannot overdraw the
  // budget and lock the key out for the rest of the window.
  if (entry.spent + cost > RATE_LIMIT_BUDGET) return false;
  entry.spent += cost;

  // Opportunistic cleanup so the map cannot grow without bound on a warm
  // instance. Cheap because it only runs on the request that trips the check.
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (now > v.resetAt) hits.delete(k);
  }

  return true;
}

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

/** Errors are never cached: the next request should get a fresh chance. */
export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Turn a thrown upstream failure into a message a person can act on.
 *
 * A SyntaxError means FPL answered with HTML instead of JSON, which is what it
 * does while "the game is being updated" between gameweeks.
 */
export function upstreamFailure(error: unknown): Response {
  if (error instanceof SyntaxError) {
    return jsonError("FPL is updating the game. Try again in a few minutes.", 503);
  }
  const timedOut = error instanceof Error && error.name === "TimeoutError";
  return jsonError(
    timedOut ? "The FPL API took too long to respond. Try again in a moment." : "Could not reach the FPL API.",
    504,
  );
}

/**
 * Fetch a path from the FPL API with a timeout.
 *
 * @param path Path relative to the API root. Callers must have validated any
 *   interpolated values first — this function does not sanitise.
 * @param revalidate Seconds to keep the response in Next's data cache. Pass
 *   LIVE (0) to bypass it entirely.
 *
 * Why live data bypasses the cache rather than using a short window: Next's
 * data cache is stale-while-revalidate, so the first request after a window
 * expires is served the *old* body while a new one is fetched in the
 * background. For a match score that means showing 0-0 an hour after full
 * time — which is exactly what it did. Sharing between viewers is handled by
 * the Cache-Control header on our own response instead, which is a plain
 * expiry rather than a stale-first one.
 */
export async function fetchUpstream(path: string, revalidate = CACHE_SECONDS): Promise<Response> {
  return fetch(`${FPL_BASE}/${path}`, {
    headers: {
      "User-Agent": "hightz/0.1 (+https://github.com/jonpaulauguste/hightz)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    ...(revalidate === LIVE ? { cache: "no-store" as const } : { next: { revalidate } }),
  });
}

/**
 * Standard success response with caching that mirrors the upstream.
 *
 * Live responses (shorter than the upstream's five minutes) get a plain
 * expiry and no stale-while-revalidate: serving the previous score while a
 * new one is fetched is the thing the live routes exist to avoid.
 */
export function jsonSuccess(data: unknown, seconds = CACHE_SECONDS): Response {
  const swr = seconds < CACHE_SECONDS ? "" : `, stale-while-revalidate=${seconds * 4}`;
  return Response.json(data, {
    headers: { "Cache-Control": `public, s-maxage=${seconds}${swr}` },
  });
}

/**
 * Run an async job over a list, a few at a time.
 *
 * A live mini-league needs one upstream request per manager. Firing fifty at
 * once is rude to an API that asks for restraint and gets us rate limited;
 * doing them one after another takes too long for a page load. A small window
 * is the middle.
 */
export async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  job: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await job(items[index]);
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * Shared wrapper: rate limit, validate the id, call upstream, map failures to
 * messages a person can act on.
 */
export async function proxyById(
  request: Request,
  rawId: string | undefined,
  buildPaths: (id: number) => Record<string, string>,
  notFoundMessage: string,
): Promise<Response> {
  if (!rateLimit(clientKey(request))) {
    return jsonError("Too many requests. Wait a minute and try again.", 429);
  }

  const id = parseId(rawId);
  if (id === null) {
    return jsonError("That does not look like a valid ID. It should be a number.", 400);
  }

  const paths = buildPaths(id);

  try {
    const entries = await Promise.all(
      Object.entries(paths).map(async ([key, path]) => {
        const response = await fetchUpstream(path);
        return [key, response] as const;
      }),
    );

    // The first path is the required one; a 404 there means the id is wrong.
    const [, primary] = entries[0];
    if (primary.status === 404) return jsonError(notFoundMessage, 404);
    if (!primary.ok) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    const payload: Record<string, unknown> = {};
    for (const [key, response] of entries) {
      // Secondary paths are allowed to fail — picks 404 before a gameweek
      // has started, which is normal rather than an error.
      payload[key] = response.ok ? await response.json() : null;
    }

    return jsonSuccess(payload);
  } catch (error) {
    return upstreamFailure(error);
  }
}
