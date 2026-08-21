import Link from "next/link";

import { DeadlineHero, type FirstKickoff } from "@/components/deadline-hero";
import { LiveFixtures } from "@/components/live-fixtures";
import { getFixtures, getGameweeks, getPlayers, getTeams } from "@/lib/data";

export default function Home() {
  const gameweeks = getGameweeks();
  const fixtures = getFixtures();
  const players = getPlayers();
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
      {/* ── Masthead block ────────────────────────────────────────────────
          Not a hero section. The countdown is the largest thing on the page
          because it is the number every manager actually feels. No CTA
          buttons, no strapline about the product. */}
      <DeadlineHero gameweeks={gameweeks} firstKickoff={firstKickoff} />

      {/* ── What this is ──────────────────────────────────────────────────
          One paragraph, plain language, no feature grid. */}
      <section className="rule">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10">
          <div className="grid lg:grid-cols-[minmax(0,22rem)_1fr] gap-8 lg:gap-16">
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] leading-[1.05]">
              Every number the game
              <br />
              gives you, arranged
              <br />
              so you can read it.
            </h2>
            <div className="max-w-2xl space-y-4 text-dim leading-relaxed">
              <p>
                Hightz pulls the official Fantasy Premier League data every few hours and
                lays it out properly. Fixture runs you can scan in one look. Player numbers
                you can sort without exporting a spreadsheet. Price pressure as it builds,
                not after it has happened.
              </p>
              <p>
                There are no tips here and nothing is trying to talk you into a transfer.
                The decision is more fun when it is yours — this just makes sure you are
                making it with everything on the table.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Gameweek fixtures + index ─────────────────────────────────── */}
      <section className="rule">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10">
          <div className="grid lg:grid-cols-[1fr_minmax(0,26rem)] gap-12 lg:gap-20">
            <div>
              <LiveFixtures gameweeks={gameweeks} fixtures={fixtures} badges={badges} />
              <p className="mt-4">
                <Link href="/fixtures" className="link-rule text-sm text-dim">
                  Fixture ticker <span aria-hidden>→</span>
                </Link>
              </p>
            </div>

            <div>
              <h2 className="kicker">Start here</h2>
              <ul className="mt-4">
                <IndexRow
                  href="/planner"
                  title="Squad planner"
                  detail="Build 15 against the real budget and club limits"
                />
                <IndexRow
                  href="/squad"
                  title="Your squad"
                  detail="Connect an FPL team ID — no sign-up"
                />
                <IndexRow
                  href="/fixtures"
                  title="Fixture ticker"
                  detail={`20 teams, difficulty-ranked runs`}
                />
                <IndexRow
                  href="/players"
                  title="Player database"
                  detail={`${players.length} players, sortable on every column`}
                />
                <IndexRow
                  href="/compare"
                  title="Compare players"
                  detail="Up to four, side by side, on one scale"
                />
                <IndexRow
                  href="/teams"
                  title="Teams"
                  detail={`${teams.length} clubs, strength and upcoming runs`}
                />
                <IndexRow
                  href="/price"
                  title="Price watch"
                  detail="Ownership and transfer pressure, sampled every 3 hours"
                />
              </ul>

              <div className="mt-10 border border-line-bright p-4">
                <div className="kicker">Not here yet</div>
                <p className="mt-2 text-sm text-dim leading-relaxed">
                  Predicted points and your own squad are waiting on data that does not
                  exist until the season starts. They will appear when the numbers behind
                  them are real, not before.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function IndexRow({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <li>
      <Link
        href={href}
        className="group flex items-baseline justify-between gap-4 py-4 border-b border-line hover:border-lime transition-colors"
      >
        <div>
          <div className="font-display font-bold tracking-tight group-hover:text-lime transition-colors">
            {title}
          </div>
          <div className="text-sm text-faint mt-0.5">{detail}</div>
        </div>
        <span aria-hidden className="text-faint group-hover:text-lime transition-colors">
          →
        </span>
      </Link>
    </li>
  );
}
