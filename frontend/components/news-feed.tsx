"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { clubColours } from "@/lib/club-colours";
import { longDate, time, ukZoneLabel } from "@/lib/format";
import { type NewsItem, type NewsKind, buildFeed, groupByDay, newsLabel, newsTone } from "@/lib/news";
import { type Packed, unpack } from "@/lib/packed";
import type { Player } from "@/lib/types";

const KINDS: Array<NewsKind | "all"> = ["all", "injury", "doubt", "suspension", "transfer"];

type Sort = "newest" | "owned";

/**
 * A player's chance of featuring, drawn as four blocks.
 *
 * The game only ever gives 0, 25, 50, 75 or 100, so a continuous bar would
 * imply a precision that is not there. Four blocks match the four real steps.
 * Zero gets words instead of an empty meter, because four unlit blocks read as
 * "no data" when what is meant is "he is not playing".
 */
function ChanceMeter({ chance }: { chance: number }) {
  if (chance === 0) return <span className="text-flare">Ruled out</span>;

  const lit = Math.round(chance / 25);

  return (
    <span className="flex items-center gap-1.5" title={`${chance}% chance of playing`}>
      <span className="flex gap-px" aria-hidden>
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={`h-2 w-1.5 ${step <= lit ? "bg-chalk" : "bg-line-bright"}`}
          />
        ))}
      </span>
      <span className="tabular-nums">{chance}% to play</span>
    </span>
  );
}

function NewsCard({ item }: { item: NewsItem }) {
  const { player } = item;
  const colour = clubColours(player.team).primary;

  return (
    <article className="relative flex flex-col overflow-hidden rounded-lg bg-ink-raised border border-line hover:border-line-bright transition-colors">
      {/* Club colour as a spine rather than a fill: it identifies the club at a
          glance without tinting the text it sits next to. */}
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ background: colour }}
      />

      <div className="flex items-start gap-3 p-4 pl-5">
        <PlayerPhoto playerCode={player.code} name={player.web_name} size={40} />

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-display font-semibold tracking-tight truncate">
              <PlayerLink id={player.id}>{player.web_name}</PlayerLink>
            </h3>
            <span
              className={`shrink-0 font-mono text-[0.625rem] uppercase tracking-[0.12em] ${newsTone(item.kind)}`}
            >
              {newsLabel(item.kind)}
            </span>
          </div>

          <div className="mt-1 flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
            <Badge teamCode={player.team_code} team={player.team} size={12} />
            {player.team} · {player.position} · £{player.price.toFixed(1)}m
          </div>
        </div>
      </div>

      <p className="px-5 pb-4 text-sm text-dim leading-snug">{item.text}</p>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-5 py-2.5 font-mono text-[0.625rem] text-faint">
        {item.addedAt && (
          <span className="tabular-nums">
            {time(item.addedAt)} {ukZoneLabel(item.addedAt)}
          </span>
        )}
        {/* A departed player's availability is not news; his replacement is. */}
        {item.chance !== null && item.kind !== "transfer" && <ChanceMeter chance={item.chance} />}
        <span
          className={`ml-auto tabular-nums ${player.selected_by_percent >= 5 ? "text-dim" : ""}`}
        >
          {player.selected_by_percent.toFixed(1)}% owned
        </span>
      </div>
    </article>
  );
}

/** Cards drawn at a time; the rest are one click away. */
const PAGE = 48;

export function NewsFeed({ players: packed, teams }: { players: Packed<Player>; teams: string[] }) {
  const players = useMemo(() => unpack(packed), [packed]);
  const [kind, setKind] = useState<NewsKind | "all">("all");
  const [team, setTeam] = useState("ALL");
  const [sort, setSort] = useState<Sort>("newest");

  const feed = useMemo(() => buildFeed(players), [players]);

  const filtered = useMemo(() => {
    const rows = feed
      .filter((item) => kind === "all" || item.kind === kind)
      .filter((item) => team === "ALL" || item.player.team === team);

    // Ownership order answers a different question to chronology: not what is
    // newest, but what breaks the most teams.
    return sort === "owned"
      ? [...rows].sort((a, b) => b.player.selected_by_percent - a.player.selected_by_percent)
      : rows;
  }, [feed, kind, team, sort]);

  // Remembered per filter combination, so changing one starts from the top.
  const view = `${kind}|${team}|${sort}`;
  const [paging, setPaging] = useState({ view, items: PAGE });
  const limit = paging.view === view ? paging.items : PAGE;
  const shown = filtered.slice(0, limit);

  const days = sort === "newest" ? groupByDay(shown) : [];

  return (
    <section>
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <span className="kicker">Type</span>
          <div className="flex max-w-full overflow-x-auto">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors ${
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

        <div className="flex items-center gap-3">
          <span className="kicker">Order</span>
          <div className="flex">
            {(["newest", "owned"] as Sort[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSort(s)}
                aria-pressed={sort === s}
                className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors ${
                  sort === s
                    ? "bg-lime text-ink border-lime"
                    : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {s === "newest" ? "Newest" : "Most owned"}
              </button>
            ))}
          </div>
        </div>

        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          {filtered.length} of {feed.length}
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-dim text-sm">Nothing matches those filters.</p>
      ) : sort === "owned" ? (
        <div className="grid gap-3 pt-6 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((item) => (
            <NewsCard key={item.player.id} item={item} />
          ))}
        </div>
      ) : (
        days.map(([day, items]) => (
          <div key={day} className="rule pt-4 pb-6">
            <div className="flex items-baseline justify-between gap-3">
              <div className="kicker">
                {day === "unknown" ? "Undated" : longDate(`${day}T12:00:00Z`)}
              </div>
              <div className="font-mono text-[0.625rem] text-faint tabular-nums">
                {items.length}
              </div>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((item) => (
                <NewsCard key={item.player.id} item={item} />
              ))}
            </div>
          </div>
        ))
      )}

      {filtered.length > limit && (
        <div className="mt-6 flex items-center gap-4">
          <button
            type="button"
            onClick={() => setPaging({ view, items: limit + PAGE })}
            className="font-mono text-xs px-3 py-1.5 border border-line-bright text-dim hover:text-chalk hover:border-lime transition-colors"
          >
            Show {Math.min(PAGE, filtered.length - limit)} more
          </button>
          <span className="font-mono text-xs text-faint tabular-nums">
            {limit} of {filtered.length}
          </span>
        </div>
      )}
    </section>
  );
}
