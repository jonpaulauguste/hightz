import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";

import { LeagueLive } from "@/components/league-live";
import type { RosterPlayer } from "@/components/team-breakdown";
import { getGameweeks, getPlayers } from "@/lib/data";
import { setPieces } from "@/lib/set-pieces";

export const metadata: Metadata = {
  title: PAGES.leagues.title,
  description: PAGES.leagues.description,
};

/** Just what a pitch card shows, keyed by id: a few KB instead of the full player table. */
function roster(): Record<number, RosterPlayer> {
  return Object.fromEntries(
    getPlayers().map((p) => [
      p.id,
      { web_name: p.web_name, code: p.code, team: p.team, position: p.position, setPieces: setPieces(p) },
    ]),
  );
}

export default function LeaguesPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.leagues} />

      <div className="mt-10">
        <LeagueLive gameweeks={getGameweeks()} roster={roster()} />
      </div>
    </div>
  );
}
