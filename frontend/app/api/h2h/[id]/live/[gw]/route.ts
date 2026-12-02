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
import { type H2HMatch, type H2HStanding, liveMatches, rankH2H } from "@/lib/h2h";
import { type EntryScore, scorePicks } from "@/lib/live";
import { buildSnapshot } from "@/lib/live-snapshot";

/**
 * GET /api/h2h/{leagueId}/live/{gameweek}
 *
 * A head-to-head league as it stands right now: this gameweek's matches with
 * both sides scored live, and the table as it would be if they ended now.
 *
 * Built like the classic league route (one server-side request per manager,
 * cached for everyone watching the same league), and capped the same way: the
 * first twenty-five matches, so fifty managers, and the first standings page.
 */

const MAX_MATCHES = 25;
const CONCURRENCY = 6;

export const maxDuration = 60;

interface UpstreamMatch {
  id: number;
  entry_1_entry: number | null;
  entry_1_name: string;
  entry_1_player_name: string;
  entry_1_points: number;
  entry_1_win: number;
  entry_1_draw: number;
  entry_1_loss: number;
  entry_2_entry: number | null;
  entry_2_name: string;
  entry_2_player_name: string;
  entry_2_points: number;
  is_bye: boolean;
}

interface UpstreamStanding {
  entry: number;
  entry_name: string;
  player_name: string;
  rank: number;
  last_rank: number;
  total: number;
  matches_won: number;
  matches_drawn: number;
  matches_lost: number;
  points_for: number;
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

  if (leagueId === null || gameweek === null || gameweek > 38) {
    return jsonError("Invalid league ID or gameweek.", 400);
  }

  try {
    const [standingsResponse, matchesResponse, snapshot] = await Promise.all([
      fetchUpstream(`leagues-h2h/${leagueId}/standings/`, LIVE),
      fetchUpstream(`leagues-h2h-matches/league/${leagueId}/?event=${gameweek}&page=1`, LIVE),
      buildSnapshot(gameweek),
    ]);

    if (standingsResponse.status === 404 || matchesResponse.status === 404) {
      return jsonError("No head-to-head league with that ID, or it is private.", 404);
    }
    if (!standingsResponse.ok || !matchesResponse.ok || !snapshot) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    const table = (await standingsResponse.json()) as {
      league?: { id: number; name: string };
      standings?: { results?: UpstreamStanding[]; has_next?: boolean };
    };
    const fixtures = (await matchesResponse.json()) as { results?: UpstreamMatch[]; has_next?: boolean };

    const upstreamMatches = (fixtures.results ?? []).filter((m) => m.entry_1_entry !== null);
    const shown = upstreamMatches.slice(0, MAX_MATCHES);
    const settled = snapshot.fixtures.length > 0 && snapshot.fixtures.every((f) => f.finished);

    const matches: H2HMatch[] = shown.map((m) => ({
      id: m.id,
      home: {
        entry: m.entry_1_entry!,
        entryName: m.entry_1_name,
        playerName: m.entry_1_player_name,
        points: m.entry_1_points,
      },
      away:
        m.is_bye || m.entry_2_entry === null
          ? null
          : {
              entry: m.entry_2_entry,
              entryName: m.entry_2_name,
              playerName: m.entry_2_player_name,
              points: m.entry_2_points,
            },
      counted: m.entry_1_win + m.entry_1_draw + m.entry_1_loss > 0,
    }));

    const entries = matches.flatMap((m) => [m.home.entry, ...(m.away ? [m.away.entry] : [])]);
    const scores = new Map<number, EntryScore>();
    let unscored = 0;

    await mapWithLimit(entries, CONCURRENCY, async (entry) => {
      try {
        const response = await fetchUpstream(
          `entry/${entry}/event/${gameweek}/picks/`,
          settled ? CACHE_SECONDS : LIVE,
        );
        if (!response.ok) return;
        const picks = (await response.json()) as UpstreamPicks;
        if (!picks.picks?.length) return;
        scores.set(
          entry,
          scorePicks(picks.picks, snapshot, picks.entry_history?.event_transfers_cost ?? 0, picks.active_chip ?? null),
        );
      } catch {
        unscored += 1;
      }
    });

    const standings: H2HStanding[] = (table.standings?.results ?? []).map((row) => ({
      entry: row.entry,
      entryName: row.entry_name,
      playerName: row.player_name,
      rank: row.rank,
      lastRank: row.last_rank,
      total: row.total,
      won: row.matches_won,
      drawn: row.matches_drawn,
      lost: row.matches_lost,
      pointsFor: row.points_for,
    }));

    const live = liveMatches(matches, scores);

    return jsonSuccess(
      {
        league: { id: table.league?.id ?? leagueId, name: table.league?.name ?? "League" },
        gameweek,
        updatedAt: snapshot.updatedAt,
        fixtures: snapshot.fixtures,
        matches: live,
        standings: rankH2H(standings, live),
        truncated:
          upstreamMatches.length > MAX_MATCHES ||
          Boolean(fixtures.has_next) ||
          Boolean(table.standings?.has_next),
        unscored,
      },
      settled ? CACHE_SECONDS : LIVE_CACHE_SECONDS,
    );
  } catch (error) {
    return upstreamFailure(error);
  }
}
