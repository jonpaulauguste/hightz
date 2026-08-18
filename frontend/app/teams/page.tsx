import type { Metadata } from "next";
import Link from "next/link";

import { fdrStyle } from "@/lib/fdr";
import { buildTicker, getFixtures, getGameweeks, getNextGameweek, getTeams } from "@/lib/data";

export const metadata: Metadata = {
  title: "Teams — Hightz",
  description:
    "All 20 Premier League clubs with attack and defence strength ratings and their next five fixtures.",
};

export default function TeamsPage() {
  const teams = getTeams();
  const fixtures = getFixtures();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  const upcoming = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, 5);

  const grid = buildTicker(fixtures, teams, upcoming);
  const sorted = [...teams].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Teams</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Twenty clubs.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          FPL rates every club&apos;s attack and defence separately for home and away. Those
          numbers drive fixture difficulty, so they are worth seeing directly rather than
          only through the colours.
        </p>
      </header>

      {/* A table, not a logo grid. The ratings are the point, and a table is
          the only layout that lets you compare them down a column. */}
      <div className="mt-12 overflow-x-auto rule">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className="text-left px-3 py-3 border-b border-line min-w-[11rem]">
                <span className="kicker">Club</span>
              </th>
              <th scope="col" className="px-2 py-3 border-b border-line">
                <span className="kicker">Att H</span>
              </th>
              <th scope="col" className="px-2 py-3 border-b border-line">
                <span className="kicker">Att A</span>
              </th>
              <th scope="col" className="px-2 py-3 border-b border-line">
                <span className="kicker">Def H</span>
              </th>
              <th scope="col" className="px-2 py-3 border-b border-line">
                <span className="kicker">Def A</span>
              </th>
              <th scope="col" className="text-left px-3 py-3 border-b border-l border-line">
                <span className="kicker">Next five</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((team) => (
              <tr key={team.id} className="hover:bg-ink-raised transition-colors">
                <th scope="row" className="text-left px-3 py-2.5 border-b border-line">
                  <Link
                    href={`/teams/${team.short_name.toLowerCase()}`}
                    className="block group"
                  >
                    <div className="font-display font-bold text-sm tracking-tight group-hover:text-lime transition-colors">
                      {team.name}
                    </div>
                    <div className="font-mono text-[0.625rem] text-faint">{team.short_name}</div>
                  </Link>
                </th>
                <Stat value={team.strength_attack_home} />
                <Stat value={team.strength_attack_away} />
                <Stat value={team.strength_defence_home} />
                <Stat value={team.strength_defence_away} />
                <td className="px-3 py-2.5 border-b border-l border-line">
                  <div className="flex gap-0.5">
                    {upcoming.map((gw) => {
                      const cells = grid.get(team.short_name)?.get(gw) ?? [];
                      if (cells.length === 0) {
                        return (
                          <span
                            key={gw}
                            className="w-14 h-7 grid place-items-center border border-dashed border-line-bright font-mono text-[0.5625rem] text-faint"
                          >
                            BLANK
                          </span>
                        );
                      }
                      return cells.map((cell, i) => (
                        <span
                          key={`${gw}-${i}`}
                          title={`GW${gw} ${cell.isHome ? "home" : "away"} v ${cell.opponent}`}
                          className={`${fdrStyle(cell.difficulty)} w-14 h-7 grid place-items-center font-mono text-[0.625rem] font-bold`}
                        >
                          {cell.opponent}
                          <span className="sr-only">{cell.isHome ? " home" : " away"}</span>
                        </span>
                      ));
                    })}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-4 text-xs text-faint max-w-2xl leading-relaxed">
        Strength ratings come straight from the FPL API. Higher is stronger. They are the
        game&apos;s own view, updated through the season, and they are what the difficulty
        colours are ultimately derived from.
      </p>
    </div>
  );
}

function Stat({ value }: { value: number }) {
  return (
    <td className="px-2 py-2.5 border-b border-line text-center">
      <span className="font-mono text-sm tabular-nums text-dim">{value}</span>
    </td>
  );
}
