import Link from "next/link";

import { Badge, PlayerPhoto } from "@/components/crest";
import { MatchPitch } from "@/components/match/match-pitch";
import { PlayerLink } from "@/components/player-link";
import { PageMethod } from "@/components/page-header";
import { TeamForm } from "@/components/team-form";
import { fill, LINEUPS, PAGES } from "@/content/copy";
import { longDate, shortDate, time } from "@/lib/format";
import { outcomeShares, pct, rankPhrase } from "@/lib/match";
import type { ClubForm, LineupSide, Lineups, MatchOdds } from "@/lib/types";

type Fixture = Lineups["fixtures"][number];

/**
 * One fixture in full: the pitch with both elevens, the odds, each side's
 * form, team news and the best picks. The strip above it switches fixture.
 *
 * Server-rendered and static, like every page it appears on: each fixture is
 * its own prerendered route, so switching is an ordinary (prefetched) link.
 */
export function MatchView({
  lineups,
  fixture,
  form,
}: {
  lineups: Lineups;
  fixture: Fixture | undefined;
  form: Record<string, ClubForm>;
}) {
  if (!fixture) return <p className="mt-10 text-dim">{LINEUPS.empty}</p>;

  const { home, away, odds } = fixture;
  const homeForm = form[home.team];
  const awayForm = form[away.team];
  const evidence = lineups.evidence;
  const seasons = evidence.seasons ?? [];

  return (
    <>
      <FixturePicker fixtures={lineups.fixtures} active={fixture.id} />

      <header className="mt-8 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="font-display text-3xl font-black tracking-[-0.03em]">
          {home.name} <span className="font-normal text-faint">v</span> {away.name}
        </h2>
        {fixture.kickoff && (
          <span className="font-mono text-xs text-faint">
            {longDate(fixture.kickoff)} · {time(fixture.kickoff)}
          </span>
        )}
      </header>

      <div className="mt-6 grid gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <MatchPitch home={home} away={away} />
          <Legend />
          <section className="mt-8">
            <h3 className="kicker">{LINEUPS.news}</h3>
            <div className="mt-3 grid gap-6 md:grid-cols-2">
              <News side={home} />
              <News side={away} />
            </div>
          </section>
        </div>

        <aside className="space-y-8">
          {odds && <Odds odds={odds} home={home} away={away} homeForm={homeForm} awayForm={awayForm} />}
          <section>
            <h3 className="kicker">{LINEUPS.picks}</h3>
            <div className="mt-3 space-y-3">
              <Picks side={home} />
              <Picks side={away} />
            </div>
          </section>
        </aside>
      </div>

      {(homeForm || awayForm) && (
        <section className="mt-12">
          <h3 className="font-display text-2xl font-black tracking-[-0.03em]">{LINEUPS.form}</h3>
          <div className="mt-5 grid gap-10 md:grid-cols-2">
            {homeForm && <TeamForm form={homeForm} name={home.name} short={home.team} code={home.code} />}
            {awayForm && <TeamForm form={awayForm} name={away.name} short={away.team} code={away.code} />}
          </div>
        </section>
      )}

      <PageMethod note={PAGES.lineups.note}>
        {fill(PAGES.lineups.footnote, {
          seasons: seasons.length ? `${seasons[0]} to ${seasons[seasons.length - 1]}` : "three seasons",
          xi: pct(evidence.xi ?? 0),
          deputy: pct(evidence.deputy ?? 0),
          fallback: pct(evidence.fallback ?? 0),
          cases: (evidence.cases ?? 0).toLocaleString("en-GB"),
          matches: (evidence.odds?.matches ?? 0).toLocaleString("en-GB"),
          skill: pct(evidence.odds?.skill ?? 0),
        })}
      </PageMethod>
    </>
  );
}

function FixturePicker({ fixtures, active }: { fixtures: Fixture[]; active: number }) {
  return (
    <nav aria-label="Fixtures" className="mt-8 flex gap-1.5 overflow-x-auto pb-1">
      {fixtures.map((f) => {
        const selected = f.id === active;
        return (
          <Link
            key={f.id}
            href={`/lineups/${f.id}`}
            aria-current={selected ? "page" : undefined}
            className={`min-w-[7.5rem] shrink-0 rounded-md border px-3 py-2 transition-colors ${
              selected ? "border-lime bg-ink-raised" : "border-line hover:border-line-bright"
            }`}
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <Badge teamCode={f.home.code} team={f.home.team} size={14} />
              {f.home.team}
              <span className="font-normal text-faint">v</span>
              {f.away.team}
              <Badge teamCode={f.away.code} team={f.away.team} size={14} />
            </span>
            {f.kickoff && (
              <span className="mt-0.5 block font-mono text-[0.625rem] text-faint">
                {shortDate(f.kickoff)} · {time(f.kickoff)}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function Legend() {
  const items = [
    ["ring-white/60", "Nailed, 80%+"],
    ["ring-caution", "Likely, 50–80%"],
    ["ring-flare", "In doubt, under 50%"],
  ];
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-dim" aria-label="Legend">
      {items.map(([ring, label]) => (
        <li key={label} className="flex items-center gap-2">
          <span aria-hidden className={`inline-block size-3 rounded-full ring-2 ${ring}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function Odds({
  odds,
  home,
  away,
  homeForm,
  awayForm,
}: {
  odds: MatchOdds;
  home: LineupSide;
  away: LineupSide;
  homeForm: ClubForm | undefined;
  awayForm: ClubForm | undefined;
}) {
  const [win, draw, lose] = outcomeShares(odds);
  const parts = [
    { label: home.team, share: win, colour: "var(--color-xg-for)" },
    { label: "Draw", share: draw, colour: "var(--color-fdr-3)" },
    { label: away.team, share: lose, colour: "var(--color-xg-against)" },
  ];

  return (
    <section>
      <h3 className="kicker">{LINEUPS.odds}</h3>

      <div className="mt-3 flex justify-between font-mono text-xs tabular-nums">
        {parts.map((p) => (
          <span key={p.label} className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: p.colour }} />
            <span className="text-dim">{p.label}</span>
            <span className="font-bold text-chalk">{p.share}%</span>
          </span>
        ))}
      </div>
      <div className="mt-2 flex h-2 gap-[2px]" role="img" aria-label={parts.map((p) => `${p.label} ${p.share}%`).join(", ")}>
        {parts.map((p) => (
          <span key={p.label} className="h-full first:rounded-l-sm last:rounded-r-sm" style={{ width: `${p.share}%`, background: p.colour }} />
        ))}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-xs tabular-nums">
        <Stat label={`${home.team} expected goals`} value={odds.homeGoals.toFixed(2)} />
        <Stat label={`${away.team} expected goals`} value={odds.awayGoals.toFixed(2)} />
        <Stat label={`${home.team} clean sheet`} value={pct(odds.homeCleanSheet)} />
        <Stat label={`${away.team} clean sheet`} value={pct(odds.awayCleanSheet)} />
        <Stat label="Both teams score" value={pct(odds.btts)} />
        <Stat
          label="Likeliest scores"
          value={odds.scores.map((s) => `${s.home}–${s.away}`).join(", ")}
        />
      </dl>

      {homeForm && awayForm && (
        <ul className="mt-4 space-y-1.5 text-sm text-dim leading-snug">
          <li>
            {fill(LINEUPS.matchup, {
              attack: home.name,
              xg: homeForm.season.xg.toFixed(2),
              rank: rankPhrase(homeForm.season.rankXg),
              defence: away.name,
              xgc: awayForm.season.xgc.toFixed(2),
              rankc: rankPhrase(awayForm.season.rankXgc),
            })}
          </li>
          <li>
            {fill(LINEUPS.matchup, {
              attack: away.name,
              xg: awayForm.season.xg.toFixed(2),
              rank: rankPhrase(awayForm.season.rankXg),
              defence: home.name,
              xgc: homeForm.season.xgc.toFixed(2),
              rankc: rankPhrase(homeForm.season.rankXgc),
            })}
          </li>
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[0.625rem] text-faint">{label}</dt>
      <dd className="mt-0.5 text-sm text-chalk">{value}</dd>
    </div>
  );
}

function Picks({ side }: { side: LineupSide }) {
  if (!side.picks?.length) return null;
  return (
    <div>
      <div className="flex items-center gap-1.5 text-xs text-dim">
        <Badge teamCode={side.code} team={side.team} size={12} />
        {side.team}
      </div>
      <ul className="mt-1.5 space-y-1">
        {side.picks.map((pick) => (
          <li key={pick.id} className="flex items-center gap-2 text-sm">
            <PlayerPhoto playerCode={pick.code} name={pick.name} size={22} />
            <PlayerLink id={pick.id} className="flex-1 truncate">
              {pick.name}
            </PlayerLink>
            <span className="font-mono text-[0.625rem] text-faint">{pick.position}</span>
            <span className="w-10 text-right font-mono font-bold tabular-nums text-lime">{pick.xp.toFixed(1)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function News({ side }: { side: LineupSide }) {
  const quiet = side.changes.length === 0 && side.risks.length === 0 && side.pushing.length === 0;
  return (
    <div>
      <div className="flex items-center gap-1.5 text-sm font-semibold">
        <Badge teamCode={side.code} team={side.team} size={14} />
        {side.name}
      </div>
      {quiet ? (
        <p className="mt-1.5 text-sm text-faint">Same eleven as last time, and nobody in doubt.</p>
      ) : (
        <ul className="mt-1.5 space-y-1 text-sm leading-snug">
          {side.changes.map((change) => (
            <li key={change.out.id}>
              <span className="text-flare">Out:</span>{" "}
              <PlayerLink id={change.out.id} className="font-semibold">
                {change.out.name}
              </PlayerLink>
              <span className="text-faint"> — {change.reason}</span>
              {change.in && (
                <>
                  <span className="text-faint"> → </span>
                  <span className="text-lime">In:</span>{" "}
                  <PlayerLink id={change.in.id} className="font-semibold">
                    {change.in.name}
                  </PlayerLink>
                  {change.why && <span className="text-faint"> ({change.why})</span>}
                </>
              )}
            </li>
          ))}
          {side.risks.length > 0 && (
            <li className="font-mono text-[0.6875rem] text-dim">
              <span className="text-caution">Rotation risk:</span>{" "}
              {side.risks.map((p) => `${p.name} ${pct(p.p)}`).join(", ")}
            </li>
          )}
          {side.pushing.length > 0 && (
            <li className="font-mono text-[0.6875rem] text-dim">
              Could start: {side.pushing.map((p) => `${p.name} ${pct(p.p)}`).join(", ")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
