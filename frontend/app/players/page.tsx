import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";
import Link from "next/link";

import { PlayerTable } from "@/components/player-table";
import {
  buildTicker,
  getFixtures,
  gameweeksPlayed,
  getGameweeks,
  getNextGameweek,
  getPlayers,
  getTeams,
} from "@/lib/data";
import { pack } from "@/lib/packed";
import type { TickerCell } from "@/lib/types";
import { PLAYER_VIEWS, ViewTabs } from "@/components/view-tabs";

export const metadata: Metadata = {
  title: PAGES.players.title,
  description: PAGES.players.description,
};

export default function PlayersPage() {
  const players = getPlayers();
  const allTeams = getTeams();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  const horizon = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, 5);

  const grid = buildTicker(getFixtures(), allTeams, horizon);
  const fixturesByTeam: Record<string, TickerCell[][]> = Object.fromEntries(
    allTeams.map((team) => [
      team.short_name,
      horizon.map((gw) => grid.get(team.short_name)?.get(gw) ?? []),
    ]),
  );

  const teams = allTeams
    .map((t) => t.short_name)
    .sort();

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      {/* Before a ball is kicked the export still holds last season's totals,
          and the page says so. After that the caveat would be false. */}
      <PageHeader
        copy={PAGES.players}
        values={{ count: players.length }}
        showNote={gameweeksPlayed() === 0}
      />
      <ViewTabs tabs={PLAYER_VIEWS} active="/players" />

      <p className="mt-6">
        <Link href="/compare" className="link-rule text-sm text-dim">
          Compare players side by side <span aria-hidden>→</span>
        </Link>
      </p>

      <div className="mt-10">
        <PlayerTable players={pack(players)} teams={teams} fixturesByTeam={fixturesByTeam} />
      </div>
    </div>
  );
}
