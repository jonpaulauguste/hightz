import type { Metadata } from "next";

import { NewsFeed } from "@/components/news-feed";
import { getPlayers, getTeams } from "@/lib/data";
import { buildFeed } from "@/lib/news";

export const metadata: Metadata = {
  title: "News — Hightz",
  description:
    "Every knock, ban and departure across the Premier League, newest first, and how many managers it hurts.",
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
          Bad news,
          <br />
          mostly.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          {count} players have a note against their name right now — knocks, bans, and a
          fair few who quietly moved abroad. Newest first, or sort by ownership to see which
          of them is about to ruin the most teams.
        </p>
      </header>

      {/* One line, not a disclaimer. Freshness is the thing worth knowing. */}
      <p className="mt-6 text-xs text-faint max-w-2xl leading-relaxed">
        The wording is the game&apos;s own; the labels are ours. It lands when it lands,
        which is sometimes a beat after the manager already said it out loud.
      </p>

      <div className="mt-10">
        <NewsFeed players={players} teams={teams} />
      </div>
    </div>
  );
}
