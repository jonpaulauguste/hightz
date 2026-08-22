import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";

import { LeagueLive } from "@/components/league-live";
import { getGameweeks } from "@/lib/data";

export const metadata: Metadata = {
  title: PAGES.leagues.title,
  description: PAGES.leagues.description,
};

export default function LeaguesPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.leagues} />

      <div className="mt-10">
        <LeagueLive gameweeks={getGameweeks()} />
      </div>
    </div>
  );
}
