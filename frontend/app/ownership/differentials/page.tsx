import type { Metadata } from "next";

import { Differentials } from "@/components/differentials";
import { PageHeader } from "@/components/page-header";
import { OWNERSHIP_VIEWS, ViewTabs } from "@/components/view-tabs";
import { PAGES } from "@/content/copy";
import { getEoBands, getHorizon, getPlayers } from "@/lib/data";
import { pack } from "@/lib/packed";

export const metadata: Metadata = {
  title: PAGES.differentials.title,
  description: PAGES.differentials.description,
};

/**
 * Differentials. A static shell: which band you are chasing depends on your
 * rank, which only your browser knows, so the ranking happens there.
 */
export default function DifferentialsPage() {
  const horizon = getHorizon();
  const first = horizon[0]?.id ?? null;

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.differentials} values={{ gameweek: first ?? "—" }} />
      <ViewTabs tabs={OWNERSHIP_VIEWS} active="/ownership/differentials" />
      <Differentials
        players={pack(getPlayers(), [
          "id",
          "web_name",
          "team",
          "team_code",
          "position",
          "price",
          "proj",
          "status",
          "chance_of_playing_next_round",
        ])}
        bands={getEoBands()}
        gameweek={first}
      />
    </div>
  );
}
