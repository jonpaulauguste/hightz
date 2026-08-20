import type { Metadata } from "next";

import { LeagueLive } from "@/components/league-live";
import { getGameweeks } from "@/lib/data";

export const metadata: Metadata = {
  title: "Leagues — Hightz",
  description:
    "Live mini-league tables: everyone's score as it stands, including the bonus points the game has not applied yet.",
};

export default function LeaguesPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Leagues</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Who&apos;s winning,
          <br />
          right now.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Your mini-league, scored live while the games are on — bonus points included
          before the game gets round to awarding them, and a count of who still has players
          left to play.
        </p>
      </header>

      <div className="mt-10">
        <LeagueLive gameweeks={getGameweeks()} />
      </div>
    </div>
  );
}
