import type { Metadata } from "next";

import { PageFootnote, PageHeader } from "@/components/page-header";
import { RotationFinder } from "@/components/rotations";
import { fill, PAGES } from "@/content/copy";
import {
  buildTicker,
  getCleanSheets,
  getFixtures,
  getGameweeks,
  getNextGameweek,
  getPlayers,
  getTeams,
} from "@/lib/data";
import { MIN_WEEKLY_POINTS, type RotationPlayer, type WeekFixture } from "@/lib/rotation";
import { setPieces } from "@/lib/set-pieces";

export const metadata: Metadata = {
  title: PAGES.rotations.title,
  description: PAGES.rotations.description,
};

/** Gameweeks the projections cover (PROJECTION_GAMEWEEKS in scripts/export_data.py). */
const HORIZON = 15;

/**
 * Rotations, club by club. Server-rendered for the data, client-side for the
 * filters: 190 pairs of clubs over fifteen weeks score in well under a
 * millisecond, so there is nothing to gain from a round trip.
 */
export default function RotationsPage() {
  const teams = getTeams();
  const next = getNextGameweek();
  const gameweeks = getGameweeks()
    .filter((gw) => (next ? gw.id >= next.id : gw.finished === 0))
    .slice(0, HORIZON)
    .map((gw) => gw.id);

  const ticker = buildTicker(getFixtures(), teams, gameweeks);
  const odds = getCleanSheets().teams;
  const fixtures: Record<string, WeekFixture[]> = Object.fromEntries(
    teams.map((team) => [
      team.short_name,
      gameweeks.map((gw) => {
        const cells = ticker.get(team.short_name)?.get(gw) ?? [];
        const matches = (odds[team.short_name] ?? []).filter((m) => m.round === gw);
        return {
          difficulty: cells.length ? cells.reduce((sum, c) => sum + c.difficulty, 0) / cells.length : null,
          label: cells.map((c) => (c.isHome ? c.opponent.toUpperCase() : c.opponent.toLowerCase())).join(" "),
          cleanSheets: matches.reduce((sum, m) => sum + m.p, 0),
          goals: matches.reduce((sum, m) => sum + (m.goals ?? 0), 0),
        };
      }),
    ]),
  );

  // Only players who could be suggested: the ones who play.
  const players: RotationPlayer[] = getPlayers()
    .filter((p) => (p.proj ?? []).slice(0, 5).some((x) => x >= MIN_WEEKLY_POINTS))
    .map((p) => ({
      id: p.id,
      name: p.web_name,
      code: p.code,
      team: p.team,
      position: p.position,
      price: p.price,
      setPieces: setPieces(p),
      xp: (p.proj ?? []).slice(0, HORIZON).map((x) => Math.round(x * 10) / 10),
    }));

  const hasOdds = Object.keys(odds).length > 0;
  const hasGoals = Object.values(odds).some((matches) => matches.some((m) => m.goals !== undefined));

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.rotations} />
      <RotationFinder
        clubs={teams.map((t) => ({ short: t.short_name, name: t.name, code: t.code }))}
        fixtures={fixtures}
        players={players}
        gameweeks={gameweeks}
        next={next?.id ?? null}
        measures={{ cleanSheets: hasOdds, goals: hasGoals }}
      />
      <PageFootnote className="mt-12">{fill(PAGES.rotations.footnote, { weeks: gameweeks.length })}</PageFootnote>
    </div>
  );
}
