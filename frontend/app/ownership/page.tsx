import type { Metadata } from "next";

import { OwnershipBoard } from "@/components/ownership";
import { PageFootnote, PageHeader } from "@/components/page-header";
import { fill, PAGES } from "@/content/copy";
import { getEo, getPlayers } from "@/lib/data";
import { marginOfError } from "@/lib/eo";
import type { EoPlayerInfo } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.ownership.title,
  description: PAGES.ownership.description,
};

export default function OwnershipPage() {
  const eo = getEo();

  // Only the players the page can show, and only what it shows of them —
  // not the whole player file, which every other page used to ship.
  const wanted = new Set(eo.bands.flatMap((band) => [...band.template, ...band.players.map((p) => p.id)]));
  const info: EoPlayerInfo[] = getPlayers()
    .filter((player) => wanted.has(player.id))
    .map((player) => ({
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
      <OwnershipBoard eo={eo} players={info} />
      <PageFootnote className="mt-12">
        {fill(PAGES.ownership.footnote, {
          sampled: smallest.toLocaleString("en-GB"),
          margin: marginOfError(smallest).toFixed(1),
        })}
      </PageFootnote>
    </div>
  );
}
