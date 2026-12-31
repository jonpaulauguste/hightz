import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader, PageMethod } from "@/components/page-header";
import { PriceBoard } from "@/components/prices/price-board";
import { PRICE_VIEWS, ViewTabs } from "@/components/view-tabs";
import { getPriceWatch } from "@/lib/data";

export const metadata: Metadata = {
  title: PAGES.price.title,
  description: PAGES.price.description,
};

export default function Page() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.price} />
      <ViewTabs tabs={PRICE_VIEWS} active="/price" />
      <div className="mt-8">
        <PriceBoard fallback={getPriceWatch().official ?? null} />
      </div>
      <PageMethod note={PAGES.price.note}>{PAGES.price.footnote}</PageMethod>
    </div>
  );
}
