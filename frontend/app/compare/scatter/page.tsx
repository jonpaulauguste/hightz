import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader, PageMethod } from "@/components/page-header";

import { Scatter } from "@/components/scatter";
import { getPlayers } from "@/lib/data";
import { pack } from "@/lib/packed";
import { COMPARE_VIEWS, ViewTabs } from "@/components/view-tabs";

export const metadata: Metadata = {
  title: PAGES.explore.title,
  description: PAGES.explore.description,
};

export default function ExplorePage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.explore} />
      <ViewTabs tabs={COMPARE_VIEWS} active="/compare/scatter" />

      <div className="mt-10">
        <Scatter players={pack(getPlayers())} />
      </div>
      <PageMethod note={PAGES.explore.note} />
    </div>
  );
}
