import type { Metadata } from "next";
import Link from "next/link";

import { Compare } from "@/components/compare";
import { getPlayers } from "@/lib/data";

export const metadata: Metadata = {
  title: "Compare players — Hightz",
  description:
    "Put up to four Fantasy Premier League players side by side across points, expected goals, minutes and price.",
};

export default function ComparePage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Compare</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Side by side.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Four players, ten metrics, one scale. Every bar is a percentile against regular
          starters, because 25 expected goals means nothing until you know what everyone
          else managed.
        </p>
      </header>

      <div className="mt-10">
        <Compare players={getPlayers()} />
      </div>

      <p className="mt-12 text-sm text-dim">
        <Link href="/players" className="link-rule">
          <span aria-hidden>←</span> Back to all players
        </Link>
      </p>
    </div>
  );
}
