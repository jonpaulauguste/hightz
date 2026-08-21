"use client";

import { FixtureList } from "@/components/fixture-list";
import type { Fixture, Gameweek } from "@/lib/types";
import { useNow } from "@/lib/use-now";

const REFRESH_MS = 60_000;

/**
 * The gameweek worth showing on the front page.
 *
 * Not the *next* one — the one being played. On a Saturday evening the useful
 * block is the afternoon's results, not a list of next week's kick-off times,
 * and the game itself keeps showing the current gameweek until the following
 * deadline. Falls back to the earliest gameweek still ahead of us in the
 * pre-season case, where nothing has been played at all.
 */
export function displayGameweek(gameweeks: Gameweek[], currentEvent: number | null): Gameweek | null {
  if (currentEvent !== null) {
    const current = gameweeks.find((gw) => gw.id === currentEvent);
    if (current) return current;
  }

  const now = Date.now();
  const started = gameweeks.filter((gw) => Date.parse(gw.deadline_time) <= now);
  if (started.length > 0) return started[started.length - 1];

  return gameweeks[0] ?? null;
}

/** Overlay live scores onto the static fixture rows. */
export function applyScores(
  fixtures: Fixture[],
  live: Array<{ id: number; finished: boolean; scoreH: number | null; scoreA: number | null }>,
): Fixture[] {
  if (live.length === 0) return fixtures;

  const byId = new Map(live.map((row) => [row.id, row]));

  return fixtures.map((fixture) => {
    const row = byId.get(fixture.id);
    if (!row || row.scoreH === null) return fixture;

    return {
      ...fixture,
      finished: row.finished ? 1 : fixture.finished,
      team_h_score: row.scoreH,
      team_a_score: row.scoreA,
    };
  });
}

/**
 * A gameweek's fixtures, with the score in them once a match has been played.
 *
 * Renders from the static export first so the list is there immediately, then
 * corrects itself. If the correction never arrives — no connection, upstream
 * down — the reader still has kick-off times rather than an error.
 */
export function LiveFixtures({
  gameweeks,
  fixtures,
  badges,
}: {
  gameweeks: Gameweek[];
  fixtures: Fixture[];
  badges: Record<string, number>;
}) {
  const now = useNow(REFRESH_MS);

  const gameweek = displayGameweek(gameweeks, now?.currentEvent ?? null);
  const rows = gameweek ? fixtures.filter((fixture) => fixture.event === gameweek.id) : [];
  const withScores = applyScores(rows, now?.fixtures ?? []);

  // "In progress" means the ball is rolling, which is not the same as FPL's
  // `finished` flag — that stays false for an hour after full time while
  // bonus is confirmed.
  const inProgress = new Set(
    (now?.fixtures ?? []).filter((f) => f.started && f.minutes < 90).map((f) => f.id),
  );
  const inPlay = inProgress.size > 0;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="kicker">{gameweek?.name ?? "Next gameweek"} fixtures</h2>
        {inPlay && (
          <span className="flex items-center gap-1.5 font-mono text-[0.625rem] text-lime">
            <span className="h-1.5 w-1.5 bg-lime animate-pulse" aria-hidden />
            Live
          </span>
        )}
      </div>

      <div className="mt-3">
        {withScores.length > 0 ? (
          <FixtureList fixtures={withScores} badges={badges} inProgress={inProgress} />
        ) : (
          <p className="text-dim text-sm py-8">No fixtures scheduled yet.</p>
        )}
      </div>
    </div>
  );
}
