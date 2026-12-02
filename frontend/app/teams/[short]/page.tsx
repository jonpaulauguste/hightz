import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/crest";
import { FixtureList } from "@/components/fixture-list";
import { PlayerLink } from "@/components/player-link";
import { TeamForm } from "@/components/team-form";
import { fdrStyle } from "@/lib/fdr";
import {
  buildTicker,
  getFixtures,
  getGameweeks,
  getNextGameweek,
  getLineups,
  getPlayers,
  getTeamForm,
  getTeams,
} from "@/lib/data";
import { outcomeShares, pct } from "@/lib/match";
import type { Player, Position } from "@/lib/types";

const POSITION_ORDER: Position[] = ["GKP", "DEF", "MID", "FWD"];

/** Prerender one page per club — twenty pages, all static. */
export function generateStaticParams() {
  return getTeams().map((team) => ({ short: team.short_name.toLowerCase() }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ short: string }>;
}): Promise<Metadata> {
  const { short } = await params;
  const team = getTeams().find((t) => t.short_name.toLowerCase() === short);
  if (!team) return { title: "Team not found — Hightz" };

  return {
    title: `${team.name} — Hightz`,
    description: `${team.name} squad, strength ratings and upcoming fixture difficulty for Fantasy Premier League.`,
  };
}

export default async function TeamPage({ params }: { params: Promise<{ short: string }> }) {
  const { short } = await params;
  const teams = getTeams();
  const team = teams.find((t) => t.short_name.toLowerCase() === short);
  if (!team) notFound();

  const squad = getPlayers().filter((p) => p.team === team.short_name);
  const fixtures = getFixtures();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  const upcoming = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, 8);

  const row = buildTicker(fixtures, teams, upcoming).get(team.short_name);

  const teamFixtures = fixtures
    .filter(
      (f) =>
        (f.home === team.short_name || f.away === team.short_name) &&
        f.event !== null &&
        upcoming.includes(f.event),
    )
    .sort((a, b) => (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? ""))
    .slice(0, 5);

  const topScorers = [...squad].sort((a, b) => b.total_points - a.total_points).slice(0, 5);

  const form = getTeamForm().teams[team.short_name];
  // The next match, if the lineups page has predicted it.
  const next = getLineups().fixtures.find(
    (f) => f.home.team === team.short_name || f.away.team === team.short_name,
  );
  const atHome = next?.home.team === team.short_name;
  const shares = next?.odds ? outcomeShares(next.odds) : null;

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <Link href="/teams" className="link-rule text-sm text-dim">
        <span aria-hidden>←</span> All teams
      </Link>

      <header className="mt-8 flex max-w-3xl items-center gap-5 sm:gap-7">
        <Badge teamCode={team.code} team={team.short_name} size={80} />
        <div className="min-w-0">
          <div className="kicker">{team.short_name}</div>
          <h1 className="mt-3 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
            {team.name}
          </h1>
        </div>
      </header>

      <div className="mt-10 rule pt-4 flex flex-wrap gap-x-10 gap-y-4">
        {/* FPL zeroes the separate attack and defence ratings between
            seasons and republishes them late; until then, the overall
            home and away ratings, as on the teams page. */}
        {team.strength_attack_home > 0 || team.strength_defence_home > 0 ? (
          <>
            <Stat label="Attack H" value={team.strength_attack_home} />
            <Stat label="Attack A" value={team.strength_attack_away} />
            <Stat label="Defence H" value={team.strength_defence_home} />
            <Stat label="Defence A" value={team.strength_defence_away} />
          </>
        ) : (
          <>
            <Stat label="Strength H" value={team.strength_overall_home} />
            <Stat label="Strength A" value={team.strength_overall_away} />
          </>
        )}
        <Stat label="Squad" value={squad.length} />
      </div>

      {(form || next) && (
        <div className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
          {form && (
            <section>
              <h2 className="kicker">Form</h2>
              <div className="mt-3">
                <TeamForm form={form} name={team.name} short={team.short_name} code={team.code} showHeader={false} />
              </div>
            </section>
          )}
          {next && next.odds && shares && (
            <section>
              <h2 className="kicker">Next match</h2>
              <p className="mt-3 font-display text-lg font-bold tracking-tight">
                {atHome ? `v ${next.away.name} (H)` : `v ${next.home.name} (A)`}
              </p>
              <dl className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                <NextStat label="Win" value={`${atHome ? shares[0] : shares[2]}%`} />
                <NextStat label="Draw" value={`${shares[1]}%`} />
                <NextStat label="Lose" value={`${atHome ? shares[2] : shares[0]}%`} />
                <NextStat
                  label="Expected goals"
                  value={(atHome ? next.odds.homeGoals : next.odds.awayGoals).toFixed(2)}
                />
                <NextStat
                  label="Clean sheet"
                  value={pct(atHome ? next.odds.homeCleanSheet : next.odds.awayCleanSheet)}
                />
                <NextStat label="Both score" value={pct(next.odds.btts)} />
              </dl>
              <Link href={`/lineups/${next.id}`} className="mt-4 inline-flex link-rule text-sm text-dim">
                Predicted lineups <span aria-hidden>→</span>
              </Link>
            </section>
          )}
        </div>
      )}

      {/* Next eight, as a single strip. Reading a club's run in one line is
          the whole reason to be on this page. */}
      <section className="mt-12">
        <h2 className="kicker">Next {upcoming.length} gameweeks</h2>
        <div tabIndex={0} className="mt-3 flex gap-0.5 overflow-x-auto pb-2">
          {upcoming.map((gw) => {
            const cells = row?.get(gw) ?? [];
            if (cells.length === 0) {
              return (
                <div key={gw} className="shrink-0 w-20">
                  <div className="kicker text-center !text-[0.5625rem]">GW{gw}</div>
                  <div className="mt-1 h-12 grid place-items-center border border-dashed border-line-bright">
                    <span className="font-mono text-[0.625rem] text-faint">BLANK</span>
                  </div>
                </div>
              );
            }
            return (
              <div key={gw} className="shrink-0 w-20">
                <div className="kicker text-center !text-[0.5625rem]">GW{gw}</div>
                <div className="mt-1 flex flex-col gap-0.5">
                  {cells.map((cell, i) => (
                    <div
                      key={i}
                      className={`${fdrStyle(cell.difficulty)} ${
                        cells.length > 1 ? "h-[1.4375rem]" : "h-12"
                      } grid place-items-center`}
                    >
                      <span className="font-mono text-[0.6875rem] font-bold leading-none">
                        {cell.opponent}
                        <span className="opacity-60">{cell.isHome ? " H" : " A"}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="mt-14 grid lg:grid-cols-[1fr_minmax(0,24rem)] gap-12 lg:gap-20">
        <section>
          <h2 className="kicker">Squad</h2>
          <div className="mt-4">
            {POSITION_ORDER.map((position) => {
              const group = squad
                .filter((p) => p.position === position)
                .sort((a, b) => b.total_points - a.total_points);
              if (group.length === 0) return null;

              return (
                <div key={position} className="rule pt-3 pb-1">
                  <div className="kicker mb-2">{position}</div>
                  <ul>
                    {group.map((player) => (
                      <PlayerRow key={player.id} player={player} />
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>

        <div>
          <section>
            <h2 className="kicker">Top scorers</h2>
            <ol className="mt-4">
              {topScorers.map((player, i) => (
                <li
                  key={player.id}
                  className="flex items-baseline gap-3 py-2.5 border-b border-line"
                >
                  <span className="font-mono text-xs text-faint tabular-nums w-4">{i + 1}</span>
                  <PlayerLink id={player.id} className="font-display font-semibold text-sm tracking-tight flex-1">
                    {player.web_name}
                  </PlayerLink>
                  <span className="font-mono text-xs text-faint">{player.position}</span>
                  <span className="font-mono text-sm font-bold tabular-nums">
                    {player.total_points}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {teamFixtures.length > 0 && (
            <section className="mt-12">
              <h2 className="kicker">Next fixtures</h2>
              <div className="mt-3">
                <FixtureList fixtures={teamFixtures} />
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{value}</div>
    </div>
  );
}

function PlayerRow({ player }: { player: Player }) {
  return (
    <li className="grid grid-cols-[1fr_auto_auto_auto] items-baseline gap-4 py-2 border-b border-line last:border-0 hover:bg-ink-raised transition-colors">
      <span className="font-display font-semibold text-sm tracking-tight truncate">
        <PlayerLink id={player.id}>{player.web_name}</PlayerLink>
        {player.status !== "a" && (
          <span role="img"
            title={player.news || "Unavailable"}
            aria-label="Availability doubt"
            className="ml-1.5 inline-block align-middle size-1.5 bg-flare"
          />
        )}
      </span>
      <span className="font-mono text-xs text-faint tabular-nums">
        £{player.price.toFixed(1)}
      </span>
      <span className="font-mono text-xs text-faint tabular-nums w-12 text-right">
        {player.selected_by_percent.toFixed(1)}%
      </span>
      <span className="font-mono text-sm tabular-nums w-10 text-right">
        {player.total_points}
      </span>
    </li>
  );
}

function NextStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line px-2 py-1.5">
      <dt className="text-[0.5625rem] text-faint">{label}</dt>
      <dd className="mt-0.5 text-sm text-chalk">{value}</dd>
    </div>
  );
}
