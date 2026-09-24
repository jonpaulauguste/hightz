import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageFootnote, PageHeader } from "@/components/page-header";

import { ScoutBoard } from "@/components/scout";
import { gameweeksPlayed, getScout } from "@/lib/data";

/**
 * Gameweeks after which the "mostly last season" caveat stops being true: a
 * player's own rates carry half the weight at about six matches
 * (SHRINK_MINUTES in src/models/scout.py).
 */
const PRIOR_DOMINATES_UNTIL = 6;

export const metadata: Metadata = {
  title: PAGES.scout.title,
  description: PAGES.scout.description,
};

export default function ScoutPage() {
  const scout = getScout();

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader
        copy={PAGES.scout}
        values={{ horizon: scout.horizon }}
        showNote={gameweeksPlayed() < PRIOR_DOMINATES_UNTIL}
      />


      <div className="mt-10">
        <ScoutBoard scout={scout} />
      </div>

      <PageFootnote className="mt-12">{PAGES.scout.footnote}</PageFootnote>
    </div>
  );
}
