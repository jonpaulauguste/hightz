import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageFootnote, PageHeader } from "@/components/page-header";

import { NewsFeed } from "@/components/news-feed";
import { getPlayers, getTeams } from "@/lib/data";
import { pack } from "@/lib/packed";
import { buildFeed } from "@/lib/news";

export const metadata: Metadata = {
  title: PAGES.news.title,
  description: PAGES.news.description,
};

export default function NewsPage() {
  const players = getPlayers();
  const teams = getTeams().map((t) => t.short_name).sort();
  const count = buildFeed(players).length;

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.news} values={{ count: count }} />

      <PageFootnote className="mt-6">{PAGES.news.footnote}</PageFootnote>

      <div className="mt-10">
        {/* Only players with a note ever reach the feed, so only they are sent
            to the browser: about a third of the league instead of all of it. */}
        <NewsFeed
          players={pack(players.filter((player) => (player.news ?? "").trim().length > 0))}
          teams={teams}
        />
      </div>
    </div>
  );
}
