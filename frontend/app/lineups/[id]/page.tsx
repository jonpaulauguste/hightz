import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MatchView } from "@/components/match/match-view";
import { PageHeader } from "@/components/page-header";
import { PAGES } from "@/content/copy";
import { getLineups, getTeamForm } from "@/lib/data";

/** One prerendered page per fixture in the gameweek. */
export function generateStaticParams() {
  return getLineups().fixtures.map((f) => ({ id: String(f.id) }));
}

function find(id: string) {
  return getLineups().fixtures.find((f) => String(f.id) === id);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const fixture = find((await params).id);
  if (!fixture) return { title: "Fixture not found — Hightz" };
  return {
    title: `${fixture.home.name} v ${fixture.away.name}: predicted lineups — Hightz`,
    description: `Predicted lineups, odds and form for ${fixture.home.name} v ${fixture.away.name}.`,
  };
}

export default async function FixtureLineupsPage({ params }: { params: Promise<{ id: string }> }) {
  const lineups = getLineups();
  const fixture = find((await params).id);
  if (!fixture) notFound();

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.lineups} values={{ gameweek: lineups.gameweek ?? "—" }} />
      <MatchView lineups={lineups} fixture={fixture} form={getTeamForm().teams} />
    </div>
  );
}
