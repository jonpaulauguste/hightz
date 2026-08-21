import type { Metadata } from "next";

import { Leaders } from "@/components/leaders";
import { getPlayers } from "@/lib/data";

export const metadata: Metadata = {
  title: "Leaders — Hightz",
  description:
    "Who tops the Premier League for goals, assists, bonus, clean sheets and value.",
};

export default function LeadersPage() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Leaders</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Top of
          <br />
          the lot.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Who leads what. Filter by position to find the best defender for clean sheets or
          the midfielder quietly racking up bonus, then go and see how they got there.
        </p>
      </header>

      <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
        <span className="text-chalk font-semibold">This season only.</span> The boards update
        while the matches are on, so a scorer turns up here about a minute after the ball
        does. Early in August that makes for some very short lists.
      </p>

      <div className="mt-10">
        <Leaders players={getPlayers()} />
      </div>
    </div>
  );
}
