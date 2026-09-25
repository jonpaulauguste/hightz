import type { Metadata } from "next";

import { PageFootnote, PageHeader } from "@/components/page-header";
import { RotationFinder } from "@/components/rotations";
import { fill, PAGES } from "@/content/copy";
import { buildTicker, getFixtures, getGameweeks, getNextGameweek, getPlayers, getTeams } from "@/lib/data";
import { MIN_WEEKLY_POINTS, type RotationPlayer, type WeekFixture } from "@/lib/rotation";
import { setPieces } from "@/lib/set-pieces";

export const metadata: Metadata = {
  title: PAGES.rotations.title,
  description: PAGES.rotations.description,
};

/** Gameweeks the projections cover (PROJECTION_GAMEWEEKS in scripts/export_data.py). */
const HORIZON = 15;

/**
 * Rotation pairs. Server-rendered for the data, client-side for the search:
 * every filter change re-scores tens of thousands of pairs, which takes a few
 * milliseconds in the browser and would take a round trip anywhere else.
 */
export default function RotationsPage() {
  const teams = getTeams();
  const next = getNextGameweek();
  const gameweeks = getGameweeks()
    .filter((gw) => (next ? gw.id >= next.id : gw.finished === 0))
    .slice(0, HORIZON)
    .map((gw) => gw.id);

  const ticker = buildTicker(getFixtures(), teams, gameweeks);
  const fixtures: Record<string, WeekFixture[]> = Object.fromEntries(
    teams.map((team) => [
      team.short_name,
      gameweeks.map((gw) => {
        const cells = ticker.get(team.short_name)?.get(gw) ?? [];
        return {
          difficulty: cells.length ? cells.reduce((sum, c) => sum + c.difficulty, 0) / cells.length : null,
          label: cells.map((c) => (c.isHome ? c.opponent.toUpperCase() : c.opponent.toLowerCase())).join(" "),
        };
      }),
    ]),
  );

  // Only players who could be half of a pair: the ones who play. Anyone who
  // averages under the threshold over every horizon never qualifies, so the
  // page need not carry him.
  const players: RotationPlayer[] = getPlayers()
    .filter((p) => (p.proj ?? []).slice(0, 5).some((x) => x >= MIN_WEEKLY_POINTS))
    .map((p) => ({
      id: p.id,
      name: p.web_name,
      code: p.code,
      team: p.team,
      teamCode: p.team_code,
      position: p.position,
      price: p.price,
      setPieces: setPieces(p),
      xp: (p.proj ?? []).slice(0, HORIZON).map((x) => Math.round(x * 10) / 10),
    }));

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.rotations} />
      <RotationFinder players={players} fixtures={fixtures} gameweeks={gameweeks} next={next?.id ?? null} />
      <PageFootnote className="mt-12">{fill(PAGES.rotations.footnote, { weeks: gameweeks.length })}</PageFootnote>
    </div>
  );
}
