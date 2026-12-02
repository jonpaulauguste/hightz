"use client";

import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/crest";

export interface TeamCard {
  short: string;
  name: string;
  code: number;
  ratings: Array<{ label: string; value: number }>;
  next: { gameweek: number; opponent: string; isHome: boolean } | null;
}

/**
 * All twenty clubs as a grid, with a search box.
 *
 * Twenty is small enough that searching is instant in the browser; the grid
 * is for finding a club, and each card goes to the club's own page, where the
 * detail lives. The fixture run is on the fixtures page, so it is not
 * repeated here.
 */
export function TeamGrid({ teams }: { teams: TeamCard[] }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? teams.filter((t) => t.name.toLowerCase().includes(needle) || t.short.toLowerCase().includes(needle))
    : teams;

  return (
    <section className="mt-10">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search clubs"
        aria-label="Search clubs"
        className="w-full max-w-sm border border-line-bright bg-ink px-3 py-2 text-sm placeholder:text-faint focus:border-lime focus:outline-none"
      />

      {shown.length === 0 ? (
        <p className="mt-8 text-sm text-dim">No club matches that.</p>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {shown.map((team) => (
            <li key={team.short}>
              <Link
                href={`/teams/${team.short.toLowerCase()}`}
                className="group flex h-full flex-col rounded-lg border border-line bg-ink-raised p-4 transition-colors hover:border-lime"
              >
                <div className="flex items-center gap-3">
                  <Badge teamCode={team.code} team={team.name} size={40} />
                  <div className="min-w-0">
                    <div className="truncate font-display font-bold tracking-tight group-hover:text-lime transition-colors">
                      {team.name}
                    </div>
                    <div className="font-mono text-[0.625rem] text-faint">{team.short}</div>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[0.6875rem] tabular-nums">
                  {team.ratings.map((rating) => (
                    <div key={rating.label} className="flex justify-between gap-2">
                      <dt className="text-faint">{rating.label}</dt>
                      <dd className="text-dim">{rating.value}</dd>
                    </div>
                  ))}
                </dl>
                {team.next && (
                  <div className="mt-auto pt-4 font-mono text-[0.6875rem] text-faint">
                    GW{team.next.gameweek}: {team.next.isHome ? "" : "at "}
                    <span className="text-chalk">{team.next.opponent}</span>
                    {team.next.isHome ? " (H)" : ""}
                  </div>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
