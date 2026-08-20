import type { Metadata } from "next";
import Link from "next/link";

import { PlayerTable } from "@/components/player-table";
import {
  buildTicker,
  getFixtures,
  getGameweeks,
  getNextGameweek,
  getPlayers,
  getTeams,
} from "@/lib/data";
import type { TickerCell } from "@/lib/types";

export const metadata: Metadata = {
  title: "Players — Hightz",
  description:
    "Every Fantasy Premier League player with points, minutes, expected goals and ownership. Sortable on every column.",
};

export default function PlayersPage() {
  const players = getPlayers();
  const allTeams = getTeams();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  const horizon = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, 5);

  const grid = buildTicker(getFixtures(), allTeams, horizon);
  const fixturesByTeam: Record<string, TickerCell[][]> = Object.fromEntries(
    allTeams.map((team) => [
      team.short_name,
      horizon.map((gw) => grid.get(team.short_name)?.get(gw) ?? []),
    ]),
  );

  const teams = allTeams
    .map((t) => t.short_name)
    .sort();

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Players</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          The Players.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          All {players.length} of them, sortable on any column. Expected goals and assists are the ones worth trusting over a
          short run — they describe the chances a player got, which repeats, rather than
          whether they went in, which does not.
        </p>
      </header>

      {/* Pre-season the API serves last season's totals, and pretending
          otherwise would quietly mislead every number on this page. */}
      <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
        <span className="text-chalk font-semibold">Season totals are from 2025/26.</span> Until
        Gameweek 1 is played, the FPL API still serves last season&apos;s numbers against
        this season&apos;s prices. Read them as form guides, not as this year&apos;s form.
      </p>

      <p className="mt-6">
        <Link href="/compare" className="link-rule text-sm text-dim">
          Compare players side by side <span aria-hidden>→</span>
        </Link>
      </p>

      <div className="mt-10">
        <PlayerTable players={players} teams={teams} fixturesByTeam={fixturesByTeam} />
      </div>
    </div>
  );
}
