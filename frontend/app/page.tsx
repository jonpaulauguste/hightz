import Link from "next/link";

import { DeadlineBrief } from "@/components/deadline-brief";
import { DeadlineHero, type FirstKickoff } from "@/components/deadline-hero";
import { LiveFixtures } from "@/components/live-fixtures";
import { getCaptain, getFixtures, getGameweeks, getPlayers, getScout, getTeams } from "@/lib/data";

/**
 * Deadline first. The clock is the biggest thing on the page because it is
 * the number every manager feels; straight under it, the four decisions it
 * is counting down to. Then the gameweek's fixtures. The sidebar is the index.
 */
export default function Home() {
  const gameweeks = getGameweeks();
  const fixtures = getFixtures();
  const teams = getTeams();

  const badges = Object.fromEntries(teams.map((t) => [t.short_name, t.code]));

  // The opening fixture of each gameweek, so the hero can name it without
  // shipping the whole fixture list twice.
  const firstKickoff: Record<number, FirstKickoff> = {};
  for (const fixture of [...fixtures].sort((a, b) =>
    (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? ""),
  )) {
    if (fixture.event !== null && !(fixture.event in firstKickoff)) {
      firstKickoff[fixture.event] = { home: fixture.home, away: fixture.away };
    }
  }

  return (
    <>
      <DeadlineHero gameweeks={gameweeks} firstKickoff={firstKickoff} />

      <DeadlineBrief
        captain={getCaptain()}
        scout={getScout()}
        players={getPlayers()}
        gameweeks={gameweeks}
      />

      <section className="rule">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10">
          <LiveFixtures gameweeks={gameweeks} fixtures={fixtures} badges={badges} />
          <p className="mt-4">
            <Link href="/fixtures" className="link-rule text-sm text-dim">
              Fixture ticker <span aria-hidden>→</span>
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
