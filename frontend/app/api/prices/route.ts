import {
  clientKey,
  fetchUpstream,
  jsonError,
  jsonSuccess,
  LIVE,
  rateLimit,
  upstreamFailure,
} from "@/lib/fpl-proxy";
import { pricePayload, type UpstreamBootstrap, type UpstreamChange } from "@/lib/prices";

/** FPL recalculates every 15 minutes; a minute is as stale as we add to that. */
const PRICE_CACHE_SECONDS = 60;

/** FPL's list of the season's changes. The page can do without it. */
async function recentChanges(): Promise<UpstreamChange[] | null> {
  try {
    const response = await fetchUpstream("stats/price-changes/", LIVE);
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return Array.isArray(body) ? (body as UpstreamChange[]) : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/prices
 *
 * Every player's progress towards a price change, when the next changes
 * happen, and the changes so far, all as FPL publishes them.
 */
export async function GET(request: Request) {
  if (!rateLimit(clientKey(request))) {
    return jsonError("Too many requests. Wait a minute and try again.", 429);
  }

  try {
    const [response, changes] = await Promise.all([fetchUpstream("bootstrap-static/", LIVE), recentChanges()]);
    if (!response.ok) return jsonError("The FPL API is not responding properly right now.", 502);

    const payload = pricePayload((await response.json()) as UpstreamBootstrap, changes);
    if (payload === null) return jsonError("FPL is not publishing price predictions right now.", 502);
    return jsonSuccess(payload, PRICE_CACHE_SECONDS);
  } catch (error) {
    return upstreamFailure(error);
  }
}
