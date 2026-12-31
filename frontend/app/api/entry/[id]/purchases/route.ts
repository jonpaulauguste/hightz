import {
  clientKey,
  COST,
  fetchUpstream,
  jsonError,
  jsonSuccess,
  parseId,
  rateLimit,
  upstreamFailure,
} from "@/lib/fpl-proxy";
import { purchases, type Purchases, type UpstreamTransfer } from "@/lib/prices";

interface History {
  current?: Array<{ event: number }>;
  chips?: Array<{ name: string; event: number }>;
}

/**
 * GET /api/entry/{teamId}/purchases
 *
 * The squad at the last deadline and what was paid for each player.
 *
 * FPL only shows purchase prices to the team's owner, but they follow from the
 * transfer history, which is public. Transfers made since the deadline are
 * private until the next one, so they are not in here.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!rateLimit(clientKey(request), COST.cheap * 2)) {
    return jsonError("Too many requests. Wait a minute and try again.", 429);
  }

  const id = parseId((await params).id);
  if (id === null) return jsonError("That does not look like a valid ID. It should be a number.", 400);

  try {
    const [entry, history, transfers] = await Promise.all([
      fetchUpstream(`entry/${id}/`),
      fetchUpstream(`entry/${id}/history/`),
      fetchUpstream(`entry/${id}/transfers/`),
    ]);
    if (entry.status === 404) {
      return jsonError("No FPL team with that ID. Check the number in your team's URL on the FPL site.", 404);
    }
    if (!entry.ok || !history.ok || !transfers.ok) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    const { started_event } = (await entry.json()) as { started_event: number };
    const { current = [], chips = [] } = (await history.json()) as History;
    const played = current.map((week) => week.event);
    if (played.length === 0) return jsonError("That team has not played a gameweek yet.", 404);

    // A Free Hit squad reverts, so the squad owned is the one before it.
    const freeHits = chips.filter((chip) => chip.name === "freehit").map((chip) => chip.event);
    const owned = played.filter((event) => !freeHits.includes(event));
    const gameweek = Math.max(...(owned.length > 0 ? owned : played));

    const picks = await fetchUpstream(`entry/${id}/event/${gameweek}/picks/`);
    if (!picks.ok) return jsonError("The FPL API is not responding properly right now.", 502);
    const { picks: squad } = (await picks.json()) as { picks: Array<{ element: number }> };

    const payload: Purchases = {
      gameweek,
      from_start: started_event === 1,
      paid: purchases(
        squad.map((pick) => pick.element),
        (await transfers.json()) as UpstreamTransfer[],
        freeHits,
      ),
    };
    return jsonSuccess(payload);
  } catch (error) {
    return upstreamFailure(error);
  }
}
