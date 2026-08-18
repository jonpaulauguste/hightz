import { clientKey, fetchUpstream, jsonError, jsonSuccess, parseId, rateLimit } from "@/lib/fpl-proxy";

/**
 * GET /api/picks/{teamId}/{gameweek}
 *
 * A manager's confirmed squad for one gameweek.
 *
 * Returns 404 until that gameweek has actually started — FPL does not expose
 * anyone's picks before the deadline passes. That is the normal pre-season
 * state, not a fault, and the planner says so rather than showing an error.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; gw: string }> },
) {
  if (!rateLimit(clientKey(request))) {
    return jsonError("Too many requests. Wait a minute and try again.", 429);
  }

  const { id, gw } = await params;
  const teamId = parseId(id);
  const gameweek = parseId(gw);

  if (teamId === null || gameweek === null || gameweek > 38) {
    return jsonError("Invalid team ID or gameweek.", 400);
  }

  try {
    const response = await fetchUpstream(`entry/${teamId}/event/${gameweek}/picks/`);

    if (response.status === 404) {
      return jsonError(
        "No confirmed squad for that gameweek yet. Picks only become readable once the deadline has passed.",
        404,
      );
    }
    if (!response.ok) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    return jsonSuccess(await response.json());
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return jsonError(
      timedOut ? "The FPL API took too long to respond." : "Could not reach the FPL API.",
      504,
    );
  }
}
