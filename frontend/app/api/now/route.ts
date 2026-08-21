import {
  clientKey,
  fetchUpstream,
  jsonError,
  jsonSuccess,
  LIVE,
  LIVE_CACHE_SECONDS,
  rateLimit,
} from "@/lib/fpl-proxy";
import { SEASON_STATS, type NowPayload, type SeasonTotals } from "@/lib/season";

/**
 * GET /api/now
 *
 * This season's totals as they stand, plus the current gameweek's scores.
 *
 * The static export is rebuilt on a schedule and is behind between runs, which
 * is invisible most of the week and glaring an hour after a match. This is the
 * top-up: the pages render from the export, then correct themselves from here.
 *
 * Only players who have actually done something are sent. In August that is
 * thirty rows rather than six hundred, and by May it is still under 60KB.
 */

interface BootstrapElement {
  id: number;
  minutes: number;
  [key: string]: unknown;
}

interface BootstrapEvent {
  id: number;
  is_current: boolean;
  is_next: boolean;
  finished: boolean;
}

interface UpstreamFixture {
  id: number;
  started: boolean;
  finished: boolean;
  minutes: number;
  team_h_score: number | null;
  team_a_score: number | null;
}

/** Pull the season stats off an element, dropping anything all-zero. */
function totals(element: BootstrapElement): SeasonTotals | null {
  const result: SeasonTotals = {};
  let any = false;

  for (const stat of SEASON_STATS) {
    // Several of these arrive as strings ("1.23"); Number handles both.
    const value = Number(element[stat] ?? 0);
    if (!Number.isFinite(value) || value === 0) continue;
    result[stat] = value;
    any = true;
  }

  return any ? result : null;
}

export async function GET(request: Request) {
  if (!rateLimit(clientKey(request))) {
    return jsonError("Too many requests. Wait a minute and try again.", 429);
  }

  try {
    const bootstrapResponse = await fetchUpstream("bootstrap-static/", LIVE);
    if (!bootstrapResponse.ok) {
      return jsonError("The FPL API is not responding properly right now.", 502);
    }

    const bootstrap = (await bootstrapResponse.json()) as {
      elements: BootstrapElement[];
      events: BootstrapEvent[];
    };

    // The gameweek being played. Falls back to the next one so the fixtures
    // block has something to show between gameweeks.
    const events = bootstrap.events ?? [];
    const current = events.find((event) => event.is_current) ?? events.find((e) => e.is_next);

    const players: Record<string, SeasonTotals> = {};
    for (const element of bootstrap.elements ?? []) {
      const stats = totals(element);
      if (stats) players[String(element.id)] = stats;
    }

    let fixtures: NowPayload["fixtures"] = [];

    if (current) {
      const response = await fetchUpstream(`fixtures/?event=${current.id}`, LIVE);
      if (response.ok) {
        const raw = (await response.json()) as UpstreamFixture[];
        fixtures = raw.map((fixture) => ({
          id: fixture.id,
          started: Boolean(fixture.started),
          finished: Boolean(fixture.finished),
          minutes: fixture.minutes ?? 0,
          scoreH: fixture.team_h_score,
          scoreA: fixture.team_a_score,
        }));
      }
    }

    const payload: NowPayload = {
      updatedAt: new Date().toISOString(),
      currentEvent: current?.id ?? null,
      currentEventFinished: Boolean(current?.finished),
      fixtures,
      players,
    };

    return jsonSuccess(payload, LIVE_CACHE_SECONDS);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return jsonError(
      timedOut ? "The FPL API took too long to respond." : "Could not reach the FPL API.",
      504,
    );
  }
}
