import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";

import { Compare } from "@/components/compare";
import { getPlayers } from "@/lib/data";
import { pack } from "@/lib/packed";
import { COMPARE_VIEWS, ViewTabs } from "@/components/view-tabs";

export const metadata: Metadata = {
  title: PAGES.compare.title,
  description: PAGES.compare.description,
};

export default function ComparePage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.compare} />
      <ViewTabs tabs={COMPARE_VIEWS} active="/compare" />

      <div className="mt-12">
        <Compare players={pack(getPlayers())} />
      </div>
    </div>
  );
}
