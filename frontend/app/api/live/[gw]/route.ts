import { buildSnapshot } from "@/lib/live-snapshot";
import {
  clientKey,
  jsonError,
  jsonSuccess,
  LIVE_CACHE_SECONDS,
  parseId,
  rateLimit,
} from "@/lib/fpl-proxy";

/**
 * GET /api/live/{gameweek}
 *
 * Live stats for one gameweek: what every player who has featured has scored,
 * the state of each match, and provisional bonus computed from the BPS
 * standings rather than waited for.
 *
 * Empty before the first kick-off — the live endpoint returns no elements at
 * all until a match starts, which is a normal state and not an error.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ gw: string }> },
) {
  if (!rateLimit(clientKey(request))) {
    return jsonError("Too many requests. Wait a minute and try again.", 429);
  }

  const { gw } = await params;
  const gameweek = parseId(gw);

  if (gameweek === null || gameweek > 38) {
    return jsonError("Invalid gameweek.", 400);
  }

  try {
    const snapshot = await buildSnapshot(gameweek);
    if (!snapshot) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    return jsonSuccess(snapshot, LIVE_CACHE_SECONDS);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return jsonError(
      timedOut ? "The FPL API took too long to respond." : "Could not reach the FPL API.",
      504,
    );
  }
}
