import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";

import { Planner } from "@/components/planner";
import {
  buildTicker,
  getFixtures,
  getGameweeks,
  getNextGameweek,
  getPlayers,
  getRules,
  getTeams,
} from "@/lib/data";
import type { TickerCell } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.planner.title,
  description: PAGES.planner.description,
};

export default function PlannerPage() {
  const teams = getTeams();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  // The five gameweeks the planner reasons about, everywhere.
  const horizon = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, 5);

  const grid = buildTicker(getFixtures(), teams, horizon);

  // Maps do not cross the server/client boundary, so flatten to a plain object
  // keyed by club short name.
  const fixturesByTeam: Record<string, TickerCell[][]> = Object.fromEntries(
    teams.map((team) => [
      team.short_name,
      horizon.map((gw) => grid.get(team.short_name)?.get(gw) ?? []),
    ]),
  );

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.planner} />


      <div className="mt-12">
        <Planner
          players={getPlayers()}
          gameweeks={gameweeks}
          rules={getRules()}
          horizon={horizon}
          fixturesByTeam={fixturesByTeam}
        />
      </div>
    </div>
  );
}
