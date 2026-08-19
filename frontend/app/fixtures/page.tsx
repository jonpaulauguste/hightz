import type { Metadata } from "next";

import { FixtureTicker, type TickerRow } from "@/components/fixture-ticker";
import { FixtureList } from "@/components/fixture-list";
import { buildTicker, getFixtures, getGameweeks, getNextGameweek, getTeams } from "@/lib/data";

export const metadata: Metadata = {
  title: "Fixtures & ticker — Hightz",
  description:
    "Fixture difficulty for all 20 Premier League clubs, ranked by how kind the next run of gameweeks looks.",
};

export default function FixturesPage() {
  const teams = getTeams();
  const fixtures = getFixtures();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  // Everything from the next gameweek onwards — a ticker showing finished
  // gameweeks would just be a results table.
  const upcoming = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id);

  const grid = buildTicker(fixtures, teams, upcoming);

  // Maps do not cross the server/client boundary, so flatten to plain arrays.
  // short_name -> club asset code, so components can render badges without
  // needing the whole teams array threaded through them.
  const badges = Object.fromEntries(teams.map((t) => [t.short_name, t.code]));

  const rows: TickerRow[] = teams.map((team) => ({
    short: team.short_name,
    name: team.name,
    code: team.code,
    cells: upcoming.map((gw) => grid.get(team.short_name)?.get(gw) ?? []),
  }));

  const nextFixtures = nextGameweek
    ? fixtures
        .filter((f) => f.event === nextGameweek.id)
        .sort((a, b) => (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? ""))
    : [];

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Fixtures</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          The Fixtures.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Every club&apos;s next fixtures, coloured by difficulty and ordered so the easiest
          runs float to the top. This is the view worth checking before you plan two
          transfers ahead.
        </p>
      </header>

      <div className="mt-12">
        <FixtureTicker rows={rows} gameweeks={upcoming} badges={badges} />
      </div>

      {nextFixtures.length > 0 && (
        <section className="mt-20 max-w-3xl">
          <h2 className="kicker">{nextGameweek?.name} in full</h2>
          <div className="mt-4">
            <FixtureList fixtures={nextFixtures} badges={badges} />
          </div>
        </section>
      )}
    </div>
  );
}
