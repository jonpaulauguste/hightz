"use client";

import { Fragment, useState } from "react";

import { Movement, ordinal, Progress } from "@/components/league-bits";
import { LiveNote } from "@/components/live-note";
import { type RosterPlayer, TeamBreakdown } from "@/components/team-breakdown";
import type { LiveH2HStanding, LiveMatch, LiveSide } from "@/lib/h2h";
import type { LiveFixture } from "@/lib/live";

export interface H2HPayload {
  league: { id: number; name: string };
  gameweek: number;
  updatedAt: string;
  fixtures: LiveFixture[];
  matches: LiveMatch[];
  standings: LiveH2HStanding[];
  truncated: boolean;
  unscored?: number;
}

/**
 * A head-to-head league: this gameweek's matches, scored live, then the
 * table as it would stand if they all ended now.
 *
 * Your own match comes first; it is the one you came for.
 */
export function H2HView({
  payload,
  teamId,
  roster,
  onRefresh,
  polling,
  retrying,
  past,
}: {
  payload: H2HPayload;
  teamId: string | null;
  roster: Record<number, RosterPlayer>;
  onRefresh: () => void;
  polling: boolean;
  retrying: boolean;
  past: boolean;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const isYou = (side: LiveSide | null) => side !== null && String(side.entry) === teamId;
  const matches = [...payload.matches].sort(
    (a, b) => Number(isYou(b.home) || isYou(b.away)) - Number(isYou(a.home) || isYou(a.away)),
  );
  const you = payload.standings.find((row) => String(row.entry) === teamId) ?? null;
  const anyPending = payload.standings.some((row) => row.pending !== null);

  return (
    <div className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 className="font-display text-[clamp(1.5rem,3.5vw,2.5rem)] font-black tracking-[-0.03em] leading-none">
          {payload.league.name}
        </h2>
        <div className="flex items-center gap-4 font-mono text-xs text-faint">
          <span>Head-to-head · GW{payload.gameweek}</span>
          {retrying && <span className="text-caution">Retrying…</span>}
          {polling && (
            <span className="flex items-center gap-1.5 text-lime">
              <span className="h-1.5 w-1.5 bg-lime animate-pulse" aria-hidden />
              Live
            </span>
          )}
          <button type="button" onClick={onRefresh} className="link-rule hover:text-chalk">
            Refresh
          </button>
        </div>
      </div>

      {you && !past && you.pending && (
        <p className="mt-6 border-l-2 border-lime pl-4 text-sm text-dim">
          <span className="text-chalk font-semibold">
            {you.pending === "W" ? "You are winning." : you.pending === "D" ? "You are level." : "You are losing."}
          </span>{" "}
          If it ends like this you are {ordinal(you.livePosition)} on {you.liveTotal} points.
        </p>
      )}

      <section className="mt-8" aria-labelledby="h2h-matches">
        <h3 id="h2h-matches" className="kicker">
          Gameweek {payload.gameweek} matches
        </h3>
        {matches.length === 0 ? (
          <p className="mt-3 text-sm text-dim">No matches in this gameweek.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {matches.map((match) => (
              <li key={match.id}>
                <div
                  className={`grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 py-3 ${
                    isYou(match.home) || isYou(match.away) ? "bg-ink-raised" : ""
                  }`}
                >
                  <Side side={match.home} leading={match.leader === match.home.entry} you={isYou(match.home)} />
                  <div className="flex flex-col items-center">
                    <span className="font-mono text-lg font-bold tabular-nums">
                      {match.home.live}
                      <span className="mx-1.5 text-faint">–</span>
                      {match.away ? match.away.live : "·"}
                    </span>
                    {match.away && (
                      <button
                        type="button"
                        onClick={() => setOpen(open === match.id ? null : match.id)}
                        aria-expanded={open === match.id}
                        className="link-rule font-mono text-[0.625rem] text-faint hover:text-chalk"
                      >
                        {open === match.id ? "Hide teams" : "Teams"}
                      </button>
                    )}
                  </div>
                  {match.away ? (
                    <Side side={match.away} leading={match.leader === match.away.entry} you={isYou(match.away)} alignEnd />
                  ) : (
                    <span className="text-right text-sm text-faint">Bye</span>
                  )}
                </div>
                {open === match.id && match.away && (
                  <div className="grid gap-4 border-t border-line lg:grid-cols-2">
                    {[match.home, match.away].map((side) => (
                      <div key={side.entry}>
                        <div className="pt-3 font-display text-sm font-semibold">{side.entryName}</div>
                        <TeamBreakdown entry={side.entry} gameweek={payload.gameweek} roster={roster} />
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10" aria-labelledby="h2h-table">
        <h3 id="h2h-table" className="kicker">
          {past ? "The table today" : anyPending ? "The table if it ended now" : "The table"}
        </h3>
        <div tabIndex={0} className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line-bright">
                <th scope="col" className="kicker text-left py-2 pr-3 w-12">
                  #
                </th>
                <th scope="col" className="kicker text-left py-2 pr-3">
                  Team
                </th>
                <th scope="col" className="kicker text-right py-2 px-3 w-28">
                  W-D-L
                </th>
                <th scope="col" className="kicker text-right py-2 px-3 w-20 hidden sm:table-cell">
                  Scored
                </th>
                <th scope="col" className="kicker text-right py-2 pl-3 w-16">
                  Pts
                </th>
              </tr>
            </thead>
            <tbody>
              {(past ? [...payload.standings].sort((a, b) => a.rank - b.rank) : payload.standings).map((row) => {
                const mine = String(row.entry) === teamId;
                const pending = past ? null : row.pending;
                return (
                  <Fragment key={row.entry}>
                    <tr className={`border-b border-line ${mine ? "bg-ink-raised" : ""}`}>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-dim">
                        <span className={mine ? "text-lime" : ""}>{past ? row.rank : row.livePosition}</span>
                        {!past && <Movement places={row.movement} />}
                      </td>
                      <td className="py-2.5 pr-3 min-w-0">
                        <div className={`truncate font-display font-semibold tracking-tight ${mine ? "text-lime" : ""}`}>
                          {row.entryName}
                        </div>
                        <div className="font-mono text-[0.625rem] text-faint truncate">{row.playerName}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-dim">
                        {row.won}-{row.drawn}-{row.lost}
                        {pending && (
                          <span
                            className={`ml-1.5 text-[0.625rem] ${pending === "W" ? "text-rise" : pending === "L" ? "text-flare" : "text-faint"}`}
                            title="This gameweek, as it stands"
                          >
                            +{pending}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-faint hidden sm:table-cell">
                        {(past ? row.pointsFor : row.livePointsFor).toLocaleString("en-GB")}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono font-bold tabular-nums">
                        {past ? row.total : row.liveTotal}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {payload.truncated && (
        <p className="mt-4 font-mono text-xs text-faint">
          The first {payload.matches.length} matches and {payload.standings.length} teams only.
        </p>
      )}
      {(payload.unscored ?? 0) > 0 && (
        <p className="mt-2 font-mono text-xs text-caution">
          {payload.unscored} {payload.unscored === 1 ? "team" : "teams"} could not be scored live and show their last
          published score.
        </p>
      )}

      <LiveNote />
    </div>
  );
}

function Side({
  side,
  leading,
  you,
  alignEnd = false,
}: {
  side: LiveSide;
  leading: boolean;
  you: boolean;
  alignEnd?: boolean;
}) {
  return (
    <div className={`min-w-0 ${alignEnd ? "text-right" : ""}`}>
      <div
        className={`truncate font-display font-semibold tracking-tight ${you ? "text-lime" : leading ? "text-chalk" : "text-dim"}`}
      >
        {side.entryName}
      </div>
      <div className={`flex items-center gap-2 font-mono text-[0.625rem] text-faint ${alignEnd ? "justify-end" : ""}`}>
        <span className="truncate">{side.playerName}</span>
        {side.score && (
          <span className="hidden sm:inline-flex">
            <Progress played={side.score.played} live={side.score.live} toPlay={side.score.toPlay} />
          </span>
        )}
      </div>
    </div>
  );
}
