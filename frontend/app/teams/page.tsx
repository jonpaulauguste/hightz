import type { Metadata } from "next";

import { PAGES, TEAMS_EARLY_STANDFIRST } from "@/content/copy";
import { PageFootnote, PageHeader } from "@/components/page-header";

import { type TeamCard, TeamGrid } from "@/components/team-grid";
import { buildTicker, getFixtures, getGameweeks, getNextGameweek, getTeams } from "@/lib/data";
import type { Team } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.teams.title,
  description: PAGES.teams.description,
};

export default function TeamsPage() {
  const teams = getTeams();
  const fixtures = getFixtures();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  const upcoming = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, 1);

  const grid = buildTicker(fixtures, teams, upcoming);
  const sorted = [...teams].sort((a, b) => a.name.localeCompare(b.name));

  /*
   * FPL resets the split attack/defence ratings between seasons and only
   * republishes them once matches have been played — right now every one of
   * them is 0. Showing four columns of zeros would look like a bug in this
   * site rather than an absence in the source, so the table falls back to the
   * overall home/away ratings, which are populated, until the detailed ones
   * return.
   */
  const hasDetailedStrength = teams.some(
    (t) => t.strength_attack_home > 0 || t.strength_defence_home > 0,
  );

  const columns: Array<{ label: string; get: (t: Team) => number }> = hasDetailedStrength
    ? [
        { label: "Att H", get: (t) => t.strength_attack_home },
        { label: "Att A", get: (t) => t.strength_attack_away },
        { label: "Def H", get: (t) => t.strength_defence_home },
        { label: "Def A", get: (t) => t.strength_defence_away },
      ]
    : [
        { label: "Home", get: (t) => t.strength_overall_home },
        { label: "Away", get: (t) => t.strength_overall_away },
      ];

  // The next gameweek's opponent only: the full run lives on the fixtures page.
  const nextId = upcoming[0];
  const cards: TeamCard[] = sorted.map((team) => {
    const cell = nextId !== undefined ? grid.get(team.short_name)?.get(nextId)?.[0] : undefined;
    return {
      short: team.short_name,
      name: team.name,
      code: team.code,
      ratings: columns.map((column) => ({ label: column.label, value: column.get(team) })),
      next: cell && nextId !== undefined ? { gameweek: nextId, opponent: cell.opponent, isHome: cell.isHome } : null,
    };
  });

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader
        copy={PAGES.teams}
        standfirst={hasDetailedStrength ? undefined : TEAMS_EARLY_STANDFIRST}
      />
      <TeamGrid teams={cards} />
      <PageFootnote className="mt-12">{PAGES.teams.footnote}</PageFootnote>
    </div>
  );
}
