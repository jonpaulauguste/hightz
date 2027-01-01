import {
  clientKey,
  fetchUpstream,
  jsonError,
  jsonSuccess,
  LIVE,
  LIVE_CACHE_SECONDS,
  parseId,
  rateLimit,
  upstreamFailure,
} from "@/lib/fpl-proxy";
import { autoSubs, livePoints, playerStat, playerState, scorePicks } from "@/lib/live";
import { buildSnapshot } from "@/lib/live-snapshot";

/**
 * GET /api/entry/{teamId}/live/{gameweek}
 *
 * One manager's gameweek as it stands: the running total, and where every
 * point came from.
 *
 * Separate from the league route because you should be able to watch your own
 * score without being in anybody's top fifty.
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
    const [picksResponse, snapshot] = await Promise.all([
      fetchUpstream(`entry/${teamId}/event/${gameweek}/picks/`, LIVE),
      buildSnapshot(gameweek),
    ]);

    if (picksResponse.status === 404) {
      return jsonError(
        "No squad for that gameweek yet. Picks only become readable once the deadline has passed.",
        404,
      );
    }
    if (!picksResponse.ok || !snapshot) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    const body = (await picksResponse.json()) as {
      picks?: Array<{
        element: number;
        position: number;
        multiplier: number;
        is_captain: boolean;
        is_vice_captain: boolean;
      }>;
      entry_history?: { event_transfers_cost?: number };
      active_chip?: string | null;
    };

    const picks = body.picks ?? [];
    const transferCost = body.entry_history?.event_transfers_cost ?? 0;
    const chip = body.active_chip ?? null;
    // The eleven as it will finish: certain auto-subs made, the armband moved.
    const fielded = new Map(autoSubs(picks, snapshot, chip).picks.map((pick) => [pick.element, pick]));

    return jsonSuccess(
      {
        gameweek,
        updatedAt: snapshot.updatedAt,
        chip,
        score: scorePicks(picks, snapshot, transferCost, chip),
        fixtures: snapshot.fixtures,
        players: picks.map((pick) => {
          const stat = playerStat(snapshot, pick.element);

          return {
            element: pick.element,
            position: pick.position,
            multiplier: fielded.get(pick.element)?.multiplier ?? pick.multiplier,
            isCaptain: pick.is_captain,
            isViceCaptain: pick.is_vice_captain,
            minutes: stat.minutes,
            points: livePoints(stat),
            provisionalBonus: stat.provisionalBonus,
            // For the breakdown behind each card, so opening one costs no request.
            bps: stat.bps,
            breakdown: stat.breakdown ?? [],
            state: playerState(snapshot.teams[String(pick.element)], snapshot.fixtures),
          };
        }),
      },
      LIVE_CACHE_SECONDS,
    );
  } catch (error) {
    return upstreamFailure(error);
  }
}
