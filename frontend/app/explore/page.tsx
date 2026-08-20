import type { Metadata } from "next";

import { Scatter } from "@/components/scatter";
import { getPlayers } from "@/lib/data";

export const metadata: Metadata = {
  title: "Explore — Hightz",
  description:
    "Plot any two Fantasy Premier League metrics against each other to find players who are good at both.",
};

export default function ExplorePage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Explore</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Find the
          <br />
          corner.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          A sorted table shows you who leads one column. It cannot show you who is good at
          two things at once — and that is usually the player worth buying. Put any two
          metrics on the axes and look at the top right.
        </p>
      </header>

      {/* Be explicit about what the API does and does not publish, so nobody
          goes looking for a metric that was never available. */}
      <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
        <span className="text-chalk font-semibold">On the metrics here:</span> the FPL API
        publishes expected goals and assists, its own Influence/Creativity/Threat indices,
        and the defensive-contribution family. It does not publish shots, touches in the box,
        or big chances — those are Opta data and are not free. Threat and Creativity are the
        closest available proxies for shot volume and chance creation.
      </p>

      <div className="mt-10">
        <Scatter players={getPlayers()} />
      </div>
    </div>
  );
}
