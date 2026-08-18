import { proxyById } from "@/lib/fpl-proxy";

/**
 * GET /api/league/{leagueId}
 *
 * Returns classic mini-league standings.
 *
 * Only the first page is fetched. Large leagues paginate, and walking every
 * page would turn one visitor's click into hundreds of upstream requests.
 * The response keeps `has_next` so the UI can say the list is truncated
 * rather than silently showing a partial table.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return proxyById(
    request,
    id,
    (leagueId) => ({ league: `leagues-classic/${leagueId}/standings/` }),
    "No league with that ID, or it is a private league we cannot read.",
  );
}
