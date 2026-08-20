import type { Metadata } from "next";

import { ConnectTeam } from "@/components/connect-team";
import { LiveScore } from "@/components/live-score";
import { getGameweeks, getPlayers } from "@/lib/data";

export const metadata: Metadata = {
  title: "Your squad — Hightz",
  description:
    "Connect your Fantasy Premier League team by ID to see your season history, mini-leagues and squad value.",
};

export default function SquadPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Your squad</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Your Squad.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Type in your team ID and Hightz will pull your history, your rank and the
          mini-leagues you are in. No sign-up, no password, nothing stored on a server.
        </p>
      </header>

      <div className="mt-12">
        <ConnectTeam />
        <LiveScore players={getPlayers()} gameweeks={getGameweeks()} />
      </div>
    </div>
  );
}
