import type { Metadata } from "next";

import { ScoutBoard } from "@/components/scout";
import { getScout } from "@/lib/data";

export const metadata: Metadata = {
  title: "The Scout — Hightz",
  description:
    "Who is worth buying for the gameweeks ahead, from underlying numbers, team quality and the fixtures — with the reasoning shown.",
};

export default function ScoutPage() {
  const scout = getScout();

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">The Scout</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Buy him
          <br />
          before they do.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Expected points for the next {scout.horizon} gameweeks, built from what players
          create, how good their team is at creating it, and who they have to play. Sorted
          into the ones everybody already owns and the ones nobody has noticed.
        </p>
      </header>

      <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
        <span className="text-chalk font-semibold">One match in, most of this is last
        season.</span>{" "}
        A player&apos;s own numbers only start outweighing their history once they have
        played about six matches, so in August the projection leans on where they left off
        and who they face next. It will get sharper every week.
      </p>

      <div className="mt-10">
        <ScoutBoard scout={scout} />
      </div>

      <p className="mt-12 text-xs text-faint max-w-3xl leading-relaxed">
        Back-tested over four seasons: a twenty-player shortlist picked this way went on to
        average 4.67 points each per gameweek, against 4.40 for picking whoever had the most
        points so far and 4.13 for picking whoever was most owned. The league average is
        1.16. Every pick who did not play counts as zero, so rotation risks are punished
        rather than excused.
      </p>
    </div>
  );
}
