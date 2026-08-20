"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { longDate, time, ukZoneLabel } from "@/lib/format";
import { type NewsKind, buildFeed, groupByDay, newsLabel, newsTone } from "@/lib/news";
import type { Player } from "@/lib/types";

const KINDS: Array<NewsKind | "all"> = ["all", "injury", "doubt", "suspension", "transfer"];

export function NewsFeed({ players, teams }: { players: Player[]; teams: string[] }) {
  const [kind, setKind] = useState<NewsKind | "all">("all");
  const [team, setTeam] = useState("ALL");

  const feed = useMemo(() => buildFeed(players), [players]);

  const filtered = useMemo(
    () =>
      feed
        .filter((item) => kind === "all" || item.kind === kind)
        .filter((item) => team === "ALL" || item.player.team === team),
    [feed, kind, team],
  );

  const days = groupByDay(filtered);

  return (
    <section>
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
        <div className="flex items-center gap-3">
          <span className="kicker">Type</span>
          <div className="flex">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 transition-colors ${
                  kind === k
                    ? "bg-lime text-ink border-lime"
                    : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {k === "all" ? "All" : newsLabel(k)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="kicker">Club</span>
          <select
            value={team}
            onChange={(e) => setTeam(e.target.value)}
            aria-label="Filter by club"
            className="select-flat bg-ink-raised border border-line-bright px-2 py-1.5 text-sm focus:border-lime focus:outline-none"
          >
            <option value="ALL">All</option>
            {teams.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          {filtered.length} of {feed.length}
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-dim text-sm">Nothing matches those filters.</p>
      ) : (
        days.map(([day, items]) => (
          <div key={day} className="rule pt-4 pb-2">
            <div className="kicker mb-3">
              {day === "unknown" ? "Undated" : longDate(`${day}T12:00:00Z`)}
            </div>
            <ul>
              {items.map((item) => (
                <li
                  key={item.player.id}
                  className="grid grid-cols-[auto_1fr_auto] items-start gap-3 py-3 border-b border-line last:border-0 hover:bg-ink-raised transition-colors"
                >
                  <PlayerPhoto
                    playerCode={item.player.code}
                    name={item.player.web_name}
                    size={32}
                  />

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-display font-semibold text-sm tracking-tight">
                        {item.player.web_name}
                      </span>
                      <span className="flex items-center gap-1 font-mono text-[0.625rem] text-faint">
                        <Badge
                          teamCode={item.player.team_code}
                          team={item.player.team}
                          size={11}
                        />
                        {item.player.team} · {item.player.position} · £
                        {item.player.price.toFixed(1)}m
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-dim leading-snug">{item.text}</p>
                  </div>

                  <div className="text-right shrink-0">
                    <div className={`font-mono text-[0.625rem] ${newsTone(item.kind)}`}>
                      {newsLabel(item.kind)}
                    </div>
                    {item.chance !== null && (
                      <div className="mt-0.5 font-mono text-xs tabular-nums text-faint">
                        {item.chance}%
                      </div>
                    )}
                    {item.addedAt && (
                      <div className="mt-0.5 font-mono text-[0.5625rem] text-faint">
                        {time(item.addedAt)} {ukZoneLabel(item.addedAt)}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
