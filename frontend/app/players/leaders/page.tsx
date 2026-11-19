import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader, PageMethod } from "@/components/page-header";

import { Leaders } from "@/components/leaders";
import { getPlayers } from "@/lib/data";
import { pack } from "@/lib/packed";
import { PLAYER_VIEWS, ViewTabs } from "@/components/view-tabs";

export const metadata: Metadata = {
  title: PAGES.leaders.title,
  description: PAGES.leaders.description,
};

export default function LeadersPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.leaders} />
      <ViewTabs tabs={PLAYER_VIEWS} active="/players/leaders" />

      <div className="mt-10">
        <Leaders players={pack(getPlayers())} />
      </div>
      <PageMethod note={PAGES.leaders.note} />
    </div>
  );
}
