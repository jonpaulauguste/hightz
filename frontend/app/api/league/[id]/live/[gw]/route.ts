import {
  CACHE_SECONDS,
  clientKey,
  COST,
  fetchUpstream,
  jsonError,
  jsonSuccess,
  LIVE,
  LIVE_CACHE_SECONDS,
  mapWithLimit,
  parseId,
  rateLimit,
  upstreamFailure,
} from "@/lib/fpl-proxy";
import { type EntryScore, type Standing, rankLive, scorePicks } from "@/lib/live";
import { buildSnapshot } from "@/lib/live-snapshot";

/**
 * GET /api/league/{leagueId}/live/{gameweek}
 *
 * A mini-league table with everyone's score as it stands right now.
 *
 * The work happens here rather than in the browser on purpose. Scoring a
 * league means one request per manager, and doing that from a phone means
 * fifty round trips over a mobile connection; doing it here means one. It also
 * means a single cached response serves everyone refreshing the same league.
 *
 * One standings page (fifty managers) at a time: `?page=2` is 51 to 100, and
 * so on. Scoring a whole large league at once would be a few hundred upstream
 * requests per viewer, which is not a reasonable thing to do to an API that
 * costs nothing to use. Live positions are re-ranked within the page.
 *
 * A gameweek whose matches are all over is settled, so its picks and the
 * response are cached like any static FPL data rather than for seconds.
 */

const MAX_ENTRIES = 50;
/** Far enough for any league worth a live table; a bound on what one URL can cost. */
const MAX_PAGE = 200;
const CONCURRENCY = 6;

// Fifty managers at six at a time, each with a 10s timeout, is a worst case
// well past Vercel's default; give the function room to finish.
export const maxDuration = 60;

interface UpstreamStanding {
  entry: number;
  entry_name: string;
  player_name: string;
  rank: number;
  last_rank: number;
  total: number;
  event_total: number;
}

interface UpstreamPicks {
  picks?: Array<{
    element: number;
    position: number;
    multiplier: number;
    is_captain: boolean;
    is_vice_captain: boolean;
  }>;
  entry_history?: { event_transfers_cost?: number };
  active_chip?: string | null;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; gw: string }> },
) {
  if (!rateLimit(clientKey(request), COST.league)) {
    return jsonError("Too many requests. Wait a minute and try again.", 429);
  }

  const { id, gw } = await params;
  const leagueId = parseId(id);
  const gameweek = parseId(gw);
  const rawPage = new URL(request.url).searchParams.get("page");
  const page = rawPage === null ? 1 : parseId(rawPage);

  if (leagueId === null || gameweek === null || gameweek > 38 || page === null || page > MAX_PAGE) {
    return jsonError("Invalid league ID, gameweek or page.", 400);
  }

  try {
    const [leagueResponse, snapshot] = await Promise.all([
      fetchUpstream(`leagues-classic/${leagueId}/standings/?page_standings=${page}`, LIVE),
      buildSnapshot(gameweek),
    ]);

    if (leagueResponse.status === 404) {
      return jsonError("No league with that ID, or it is private.", 404);
    }
    if (!leagueResponse.ok || !snapshot) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    const league = (await leagueResponse.json()) as {
      league: { id: number; name: string };
      standings: { results: UpstreamStanding[]; has_next: boolean };
    };

    const results = league.standings?.results ?? [];
    const scored = results.slice(0, MAX_ENTRIES);
    const settled = snapshot.fixtures.length > 0 && snapshot.fixtures.every((f) => f.finished);

    const standings: Standing[] = scored.map((row) => ({
      entry: row.entry,
      entryName: row.entry_name,
      playerName: row.player_name,
      rank: row.rank,
      lastRank: row.last_rank,
      total: row.total,
      eventTotal: row.event_total,
    }));

    const scores = new Map<number, EntryScore>();

    let unscored = 0;

    await mapWithLimit(scored, CONCURRENCY, async (row) => {
      // One manager's picks timing out should cost that row its live score,
      // not the whole league its table. They fall back to the published total.
      try {
        const response = await fetchUpstream(
          `entry/${row.entry}/event/${gameweek}/picks/`,
          settled ? CACHE_SECONDS : LIVE,
        );

        // A manager with no picks for this gameweek — joined late, or the
        // gameweek has not started — simply keeps their published total.
        if (!response.ok) return;

        const picks = (await response.json()) as UpstreamPicks;
        if (!picks.picks?.length) return;

        scores.set(
          row.entry,
          scorePicks(
            picks.picks,
            snapshot,
            picks.entry_history?.event_transfers_cost ?? 0,
            picks.active_chip ?? null,
          ),
        );
      } catch {
        unscored += 1;
      }
    });

    return jsonSuccess(
      {
        league: { id: league.league?.id ?? leagueId, name: league.league?.name ?? "League" },
        gameweek,
        updatedAt: snapshot.updatedAt,
        fixtures: snapshot.fixtures,
        standings: rankLive(standings, scores, (page - 1) * MAX_ENTRIES),
        page,
        truncated: results.length > MAX_ENTRIES || Boolean(league.standings?.has_next),
        unscored,
      },
      settled ? CACHE_SECONDS : LIVE_CACHE_SECONDS,
    );
  } catch (error) {
    return upstreamFailure(error);
  }
}
