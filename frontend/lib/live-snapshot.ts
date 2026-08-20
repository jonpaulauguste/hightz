/**
 * Building a live gameweek snapshot, server-side.
 *
 * Two upstream calls become one small object the browser can score against:
 * `event/{gw}/live/` for what every player has done, and `fixtures/?event={gw}`
 * for match state and the BPS standings that provisional bonus comes from.
 *
 * The payload is trimmed hard. The raw live response is around a megabyte of
 * every player in the game, most of them on zero; sending that to a phone on
 * a train to display a fifteen-man team would be careless.
 */

import { pendingBonus } from "@/lib/bonus";
import { getPlayers, getTeams } from "@/lib/data";
import { fetchUpstream, LIVE_CACHE_SECONDS } from "@/lib/fpl-proxy";
import type { LiveFixture, LiveSnapshot } from "@/lib/live";

/** Shape of the fields we read from `event/{gw}/live/`. */
interface UpstreamElement {
  id: number;
  stats?: { minutes?: number; total_points?: number; bps?: number };
}

interface UpstreamFixture {
  id: number;
  team_h: number;
  team_a: number;
  team_h_score: number | null;
  team_a_score: number | null;
  started: boolean;
  finished: boolean;
  minutes: number;
  stats?: Array<{
    identifier: string;
    h: Array<{ element: number; value: number }>;
    a: Array<{ element: number; value: number }>;
  }>;
}

/**
 * Element id to team id, from the static exports.
 *
 * The live endpoints do not say which club a player belongs to, and fetching
 * bootstrap-static for it would mean a megabyte per request for information
 * that changes twice a season. Cached for the life of the serverless instance.
 */
let teamsByElement: Record<string, number> | null = null;

export function elementTeams(): Record<string, number> {
  if (teamsByElement) return teamsByElement;

  const teamIdByShortName = new Map(getTeams().map((team) => [team.short_name, team.id]));
  const mapping: Record<string, number> = {};

  for (const player of getPlayers()) {
    const teamId = teamIdByShortName.get(player.team);
    if (teamId !== undefined) mapping[String(player.id)] = teamId;
  }

  teamsByElement = mapping;
  return mapping;
}

function toFixture(fixture: UpstreamFixture): LiveFixture {
  return {
    id: fixture.id,
    teamH: fixture.team_h,
    teamA: fixture.team_a,
    started: Boolean(fixture.started),
    finished: Boolean(fixture.finished),
    minutes: fixture.minutes ?? 0,
    scoreH: fixture.team_h_score,
    scoreA: fixture.team_a_score,
  };
}

/**
 * Fetch and assemble the snapshot for one gameweek.
 *
 * @param gameweek Gameweek number, already validated.
 * @returns The snapshot, or null if the upstream refused either call.
 */
export async function buildSnapshot(gameweek: number): Promise<LiveSnapshot | null> {
  const [liveResponse, fixturesResponse] = await Promise.all([
    fetchUpstream(`event/${gameweek}/live/`, LIVE_CACHE_SECONDS),
    fetchUpstream(`fixtures/?event=${gameweek}`, LIVE_CACHE_SECONDS),
  ]);

  if (!liveResponse.ok || !fixturesResponse.ok) return null;

  const live = (await liveResponse.json()) as { elements?: UpstreamElement[] };
  const rawFixtures = (await fixturesResponse.json()) as UpstreamFixture[];

  const { provisional } = pendingBonus(
    rawFixtures.map((fixture) => ({
      id: fixture.id,
      started: Boolean(fixture.started),
      finished: Boolean(fixture.finished),
      stats: fixture.stats,
    })),
  );

  const players: LiveSnapshot["players"] = {};

  for (const element of live.elements ?? []) {
    const stats = element.stats ?? {};
    const minutes = stats.minutes ?? 0;
    const points = stats.total_points ?? 0;
    const bonus = provisional.get(element.id) ?? 0;

    // Everyone else is on zero and stays on zero; the client defaults to that.
    if (minutes === 0 && points === 0 && bonus === 0) continue;

    players[String(element.id)] = {
      minutes,
      points,
      bps: stats.bps ?? 0,
      provisionalBonus: bonus,
    };
  }

  return {
    gameweek,
    updatedAt: new Date().toISOString(),
    fixtures: rawFixtures.map(toFixture),
    players,
    teams: elementTeams(),
  };
}
