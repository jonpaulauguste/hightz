import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";
import { RecentChanges } from "@/components/prices/recent-changes";
import { PRICE_VIEWS, ViewTabs } from "@/components/view-tabs";

export const metadata: Metadata = {
  title: PAGES.priceChanges.title,
  description: PAGES.priceChanges.description,
};

export default function Page() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.priceChanges} />
      <ViewTabs tabs={PRICE_VIEWS} active="/price/changes" />
      <div className="mt-8">
        <RecentChanges />
      </div>
    </div>
  );
}
