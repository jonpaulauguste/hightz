import type { Metadata } from "next";

import { MatchView } from "@/components/match/match-view";
import { PageHeader } from "@/components/page-header";
import { PAGES } from "@/content/copy";
import { getLineups, getTeamForm } from "@/lib/data";

export const metadata: Metadata = {
  title: PAGES.lineups.title,
  description: PAGES.lineups.description,
};

/**
 * The first fixture of the gameweek, with a strip to pick any other. Each
 * fixture also has its own prerendered page at /lineups/[id], so a match can
 * be linked to directly.
 */
export default function LineupsPage() {
  const lineups = getLineups();

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.lineups} values={{ gameweek: lineups.gameweek ?? "—" }} />
      <MatchView lineups={lineups} fixture={lineups.fixtures[0]} form={getTeamForm().teams} />
    </div>
  );
}
