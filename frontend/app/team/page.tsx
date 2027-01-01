import type { Metadata } from "next";

import { BestTransfers } from "@/components/best-transfers";
import { ConnectTeam } from "@/components/connect-team";
import { LeagueLive } from "@/components/league-live";
import { LiveScore } from "@/components/live-score";
import { PageHeader } from "@/components/page-header";
import type { RosterPlayer } from "@/components/team-breakdown";
import { TeamMoney } from "@/components/team-money";
import { PAGES } from "@/content/copy";
import { getEoBands, getGameweeks, getHorizon, getPlayers, getTransferOutlook } from "@/lib/data";
import { pack } from "@/lib/packed";
import { setPieces } from "@/lib/set-pieces";

export const metadata: Metadata = {
  title: PAGES.team.title,
  description: PAGES.team.description,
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

/**
 * Everything about your own team in one place: who you are, your gameweek as
 * it happens, your leagues as they happen, then your history. This used to
 * be two pages (Squad and Leagues) that each loaded the same team.
 */
export default function TeamPage() {
  const gameweeks = getGameweeks();
  // One object for both who need it, so the page carries the players once.
  const squad = {
    players: pack(getPlayers(), ["id", "web_name", "team", "position", "price", "proj"]),
    horizon: getHorizon().map((gw) => ({ id: gw.id, deadline: gw.deadline_time })),
    outlook: getTransferOutlook(),
  };

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.team} />

      <div className="mt-10">
        <ConnectTeam money={<TeamMoney {...squad} />}>
          <LiveScore
            players={pack(getPlayers(), ["id", "code", "web_name", "team", "team_code", "position"])}
            gameweeks={gameweeks}
          />
          <BestTransfers {...squad} bands={getEoBands()} />
          <section className="mt-12">
            <h2 className="kicker mb-4">Mini-leagues</h2>
            <LeagueLive gameweeks={gameweeks} roster={roster()} />
          </section>
        </ConnectTeam>
      </div>
    </div>
  );
}
