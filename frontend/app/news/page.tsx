import type { Metadata } from "next";

import { NewsFeed } from "@/components/news-feed";
import { getPlayers, getTeams } from "@/lib/data";
import { buildFeed } from "@/lib/news";

export const metadata: Metadata = {
  title: "News — Hightz",
  description:
    "Injuries, suspensions and transfers across the Premier League, newest first, from the official FPL player status feed.",
};

export default function NewsPage() {
  const players = getPlayers();
  const teams = getTeams().map((t) => t.short_name).sort();
  const count = buildFeed(players).length;

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">News</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          What changed.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          {count} players currently carry a status note — injuries, suspensions, loans and
          permanent moves. FPL publishes these one player at a time; here they are in the
          order they happened.
        </p>
      </header>

      {/* Say where this comes from and what it is not. */}
      <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
        <span className="text-chalk font-semibold">Straight from the FPL API.</span> This is
        the game&apos;s own wording, not reporting — it updates when FPL updates it, which is
        usually a little behind the clubs. Categories are inferred from the text, since the
        API gives a status code but does not separate a transfer from an injury.
      </p>

      <div className="mt-10">
        <NewsFeed players={players} teams={teams} />
      </div>
    </div>
  );
}
