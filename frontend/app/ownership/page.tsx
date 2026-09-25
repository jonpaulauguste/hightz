import type { Metadata } from "next";

import { OwnershipBoard } from "@/components/ownership";
import { PageFootnote, PageHeader } from "@/components/page-header";
import { fill, PAGES } from "@/content/copy";
import { getEo, getNextGameweek, getPlayers } from "@/lib/data";
import { marginOfError } from "@/lib/eo";
import type { EoPlayerInfo } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.ownership.title,
  description: PAGES.ownership.description,
};

export default function OwnershipPage() {
  const eo = getEo();

  // Only what the page shows of each player — not the whole player file. All
  // players, not just those the bands own: your own team can hold anyone.
  const info: EoPlayerInfo[] = getPlayers().map((player) => ({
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
      <OwnershipBoard eo={eo} players={info} nextGameweek={getNextGameweek()?.id ?? null} />
      <PageFootnote className="mt-12">
        {fill(PAGES.ownership.footnote, {
          sampled: smallest.toLocaleString("en-GB"),
          margin: marginOfError(smallest).toFixed(1),
        })}
      </PageFootnote>
    </div>
  );
}
