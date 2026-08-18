import { proxyById } from "@/lib/fpl-proxy";

/**
 * GET /api/entry/{teamId}
 *
 * Returns a manager's profile and season history.
 *
 * `/my-team/{id}/` is deliberately not proxied: it requires an FPL login, so
 * pending transfers and free-transfer counts are simply not available to us.
 * We never ask anyone for their FPL password.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return proxyById(
    request,
    id,
    (teamId) => ({
      entry: `entry/${teamId}/`,
      history: `entry/${teamId}/history/`,
    }),
    "No FPL team with that ID. Check the number in your team's URL on the FPL site.",
  );
}
