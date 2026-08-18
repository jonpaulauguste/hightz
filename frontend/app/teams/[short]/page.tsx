import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { FixtureList } from "@/components/fixture-list";
import { fdrStyle } from "@/lib/fdr";
import {
  buildTicker,
  getFixtures,
  getGameweeks,
  getNextGameweek,
  getPlayers,
  getTeams,
} from "@/lib/data";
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

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <Link href="/teams" className="link-rule text-sm text-dim">
        <span aria-hidden>←</span> All teams
      </Link>

      <header className="mt-8 max-w-3xl">
        <div className="kicker">{team.short_name}</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          {team.name}
        </h1>
      </header>

      <div className="mt-10 rule pt-4 flex flex-wrap gap-x-10 gap-y-4">
        <Stat label="Attack H" value={team.strength_attack_home} />
        <Stat label="Attack A" value={team.strength_attack_away} />
        <Stat label="Defence H" value={team.strength_defence_home} />
        <Stat label="Defence A" value={team.strength_defence_away} />
        <Stat label="Squad" value={squad.length} />
      </div>

      {/* Next eight, as a single strip. Reading a club's run in one line is
          the whole reason to be on this page. */}
      <section className="mt-12">
        <h2 className="kicker">Next {upcoming.length} gameweeks</h2>
        <div className="mt-3 flex gap-0.5 overflow-x-auto pb-2">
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
            <h2 className="kicker">Top scorers last season</h2>
            <ol className="mt-4">
              {topScorers.map((player, i) => (
                <li
                  key={player.id}
                  className="flex items-baseline gap-3 py-2.5 border-b border-line"
                >
                  <span className="font-mono text-xs text-faint tabular-nums w-4">{i + 1}</span>
                  <span className="font-display font-semibold text-sm tracking-tight flex-1">
                    {player.web_name}
                  </span>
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
        {player.web_name}
        {player.status !== "a" && (
          <span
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
