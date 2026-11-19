import type { Metadata } from "next";

import { Planner } from "@/components/planner/planner";
import { PageFootnote } from "@/components/page-header";
import { PAGES } from "@/content/copy";
import {
  buildTicker,
  getEo,
  getFixtures,
  getGameweeks,
  getNextGameweek,
  getPlayers,
  getRules,
  getTeams,
} from "@/lib/data";
import { pack } from "@/lib/packed";
import type { TickerCell } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.planner.title,
  description: PAGES.planner.description,
};

/**
 * Gameweeks the plan covers: every projection is made fifteen ahead
 * (PROJECTION_GAMEWEEKS in scripts/export_data.py). Five was too short to plan
 * a Wildcard or a run of fixtures.
 */
const HORIZON = 15;

export default function PlannerPage() {
  const teams = getTeams();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  const upcoming = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .slice(0, HORIZON);
  const horizon = upcoming.map((gw) => gw.id);

  const grid = buildTicker(getFixtures(), teams, horizon);

  // Maps do not cross the server/client boundary, so flatten to a plain object
  // keyed by club short name.
  const fixturesByTeam: Record<string, TickerCell[][]> = Object.fromEntries(
    teams.map((team) => [
      team.short_name,
      horizon.map((gw) => grid.get(team.short_name)?.get(gw) ?? []),
    ]),
  );

  const copy = PAGES.planner;

  // Ownership per rank band for the cards: just player id -> percent owned.
  const ownership = getEo().bands.map((band) => ({
    label: band.label,
    first: band.first,
    last: band.last,
    owned: Object.fromEntries(band.players.map((p) => [p.id, p.owned])),
  }));

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-8 sm:py-10">
      {/* A tool, not an article: a compact header so the pitch starts near
          the top of the screen rather than below a headline. */}
      <header className="mb-6 max-w-3xl">
        <div className="kicker">{copy.kicker}</div>
        <h1 className="mt-2 font-display text-3xl font-black tracking-[-0.03em]">{copy.headline}</h1>
        <p className="mt-2 text-dim">{copy.standfirst}</p>
      </header>

      <Planner
        players={pack(getPlayers())}
        ownership={ownership}
        horizon={upcoming.map((gw) => ({ id: gw.id, deadline: gw.deadline_time }))}
        fixturesByTeam={fixturesByTeam}
        chipRules={getRules().chips}
        teams={teams.map((t) => t.short_name).sort()}
      />

      <PageFootnote className="mt-10">
        <span className="text-dim font-semibold">{copy.note.lead}</span> {copy.note.body}
      </PageFootnote>
    </div>
  );
}
