import type { Metadata } from "next";

import { Compare } from "@/components/compare";
import { getPlayers } from "@/lib/data";

export const metadata: Metadata = {
  title: "Compare — Hightz",
  description:
    "Compare Fantasy Premier League players side by side on a radar of expected goals, assists, threat, creativity and defensive work.",
};

export default function ComparePage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Compare</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Two players,
          <br />
          one shape.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Pick players of the same position and see what kind of footballer each one is.
          Every axis is a percentile against their positional peers, so the shape shows
          strengths rather than raw totals.
        </p>
      </header>

      <div className="mt-12">
        <Compare players={getPlayers()} />
      </div>
    </div>
  );
}
