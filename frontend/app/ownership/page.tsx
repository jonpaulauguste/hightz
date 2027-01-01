import type { Metadata } from "next";

import { OwnershipBoard } from "@/components/ownership";
import { PageMethod, PageHeader } from "@/components/page-header";
import { fill, PAGES } from "@/content/copy";
import { getGameweeks, getNextGameweek, getPlayers, getProjectedEo } from "@/lib/data";
import { marginOfError } from "@/lib/eo";
import type { EoPlayerInfo } from "@/lib/types";
import { OWNERSHIP_VIEWS, ViewTabs } from "@/components/view-tabs";

export const metadata: Metadata = {
  title: PAGES.ownership.title,
  description: PAGES.ownership.description,
};

export default function OwnershipPage() {
  const eo = getProjectedEo();
  const players = getPlayers();
  const next = getNextGameweek()?.id ?? null;

  // Only what the page shows of each player — not the whole player file. All
  // players, not just those the bands own: your own team can hold anyone.
  const info: EoPlayerInfo[] = players.map((player) => ({
      id: player.id,
      name: player.web_name,
      team: player.team,
      teamCode: player.team_code,
      position: player.position,
      price: player.price,
      code: player.code,
    }));

  const smallest = Math.min(...eo.bands.map((band) => band.sampled));

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.ownership} values={{ gameweek: eo.gameweek }} />
      <ViewTabs tabs={OWNERSHIP_VIEWS} active="/ownership" />
      <OwnershipBoard eo={eo} players={info} gameweeks={getGameweeks()} nextGameweek={next} />
      <PageMethod note={PAGES.ownership.note}>
        {fill(PAGES.ownership.footnote, {
          sampled: smallest.toLocaleString("en-GB"),
          margin: marginOfError(smallest).toFixed(1),
        })}
      </PageMethod>
    </div>
  );
}
