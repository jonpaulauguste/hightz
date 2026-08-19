import type { Metadata } from "next";
import Link from "next/link";

import { Badge } from "@/components/crest";
import { fdrStyle } from "@/lib/fdr";
import { buildTicker, getFixtures, getGameweeks, getNextGameweek, getTeams } from "@/lib/data";
import type { Team } from "@/lib/types";

export const metadata: Metadata = {
  title: "Teams — Hightz",
  description:
    "All 20 Premier League clubs with strength ratings and their next five fixtures.",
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
  const badges = Object.fromEntries(teams.map((t) => [t.short_name, t.code]));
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

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Teams</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          The Teams.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          {hasDetailedStrength
            ? "FPL rates every club's attack and defence separately for home and away. Those numbers drive fixture difficulty, so they are worth seeing directly rather than only through the colours."
            : "FPL rates every club's strength at home and away, and those numbers drive fixture difficulty. The separate attack and defence ratings reset for the new season and return once matches have been played."}
        </p>
      </header>

      {/* A table, not a logo grid. The ratings are the point, and a table is
          the only layout that lets you compare them down a column. */}
      <div className="mt-12 overflow-x-auto rule">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className="text-left px-3 py-3 border-b border-line w-full min-w-[12rem]">
                <span className="kicker">Club</span>
              </th>
              {columns.map((column) => (
                <th key={column.label} className="px-3 py-3 border-b border-line whitespace-nowrap">
                  <span className="kicker">{column.label}</span>
                </th>
              ))}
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
                    className="group flex items-center gap-3"
                  >
                    <Badge teamCode={team.code} team={team.name} size={26} />
                    <span>
                      <span className="block font-display font-bold text-sm tracking-tight group-hover:text-lime transition-colors">
                        {team.name}
                      </span>
                      <span className="block font-mono text-[0.625rem] text-faint">
                        {team.short_name}
                      </span>
                    </span>
                  </Link>
                </th>

                {columns.map((column) => (
                  <td
                    key={column.label}
                    className="px-3 py-2.5 border-b border-line text-center"
                  >
                    <span className="font-mono text-sm tabular-nums text-dim">
                      {column.get(team)}
                    </span>
                  </td>
                ))}

                <td className="px-3 py-2.5 border-b border-l border-line">
                  <div className="flex gap-0.5">
                    {upcoming.map((gw) => {
                      const cells = grid.get(team.short_name)?.get(gw) ?? [];
                      if (cells.length === 0) {
                        return (
                          <span
                            key={gw}
                            className="w-16 h-7 grid place-items-center border border-dashed border-line-bright font-mono text-[0.5625rem] text-faint"
                          >
                            BLANK
                          </span>
                        );
                      }
                      return cells.map((cell, i) => (
                        <span
                          key={`${gw}-${i}`}
                          title={`GW${gw} ${cell.isHome ? "home" : "away"} v ${cell.opponent}`}
                          className={`${fdrStyle(cell.difficulty)} w-16 h-7 flex items-center justify-center gap-1 font-mono text-[0.625rem] font-bold`}
                        >
                          <Badge
                            teamCode={badges[cell.opponent]}
                            team={cell.opponent}
                            size={13}
                            className="ring-1 ring-black/15 bg-white/85 p-px"
                          />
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
