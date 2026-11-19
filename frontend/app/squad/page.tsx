import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";

import { ConnectTeam } from "@/components/connect-team";
import { LiveScore } from "@/components/live-score";
import { getGameweeks, getPlayers } from "@/lib/data";
import { pack } from "@/lib/packed";

export const metadata: Metadata = {
  title: PAGES.squad.title,
  description: PAGES.squad.description,
};

export default function SquadPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.squad} />

      <div className="mt-12">
        <ConnectTeam />
        <LiveScore
          players={pack(getPlayers(), ["id", "code", "web_name", "team", "team_code"])} gameweeks={getGameweeks()} />
      </div>
    </div>
  );
}
