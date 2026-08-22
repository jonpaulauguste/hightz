import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageFootnote, PageHeader } from "@/components/page-header";

import { NewsFeed } from "@/components/news-feed";
import { getPlayers, getTeams } from "@/lib/data";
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
        <NewsFeed players={players} teams={teams} />
      </div>
    </div>
  );
}
