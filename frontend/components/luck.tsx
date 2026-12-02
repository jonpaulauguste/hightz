"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/crest";
import { LuckChart } from "@/components/luck-chart";
import { PlayerLink } from "@/components/player-link";
import { fill, LUCK, PAGES } from "@/content/copy";
import {
  breakdown,
  ledger,
  methodValues,
  oneIn,
  rankLabel,
  signed,
  sortTeams,
  standouts,
  TEAM_SORTS,
  type TeamSortKey,
  UNUSUAL,
} from "@/lib/luck";
import type { Luck, LuckPlayer, LuckTeam, LuckWindow, Position } from "@/lib/types";

const POSITIONS: Array<Position | "ALL"> = ["ALL", "DEF", "MID", "FWD"];

/** Players on each list. */
const PER_LIST = 10;

export function LuckBoard({ luck }: { luck: Luck }) {
  const season = luck.windows.find((w) => w.key === "season");
  const recent = luck.windows.find((w) => w.key === "recent");

  const [windowKey, setWindowKey] = useState<"season" | "recent">("season");
  const [position, setPosition] = useState<Position | "ALL">("ALL");

  // Until more gameweeks have been played than the recent window covers, the
  // two views are the same numbers under different names.
  const recentDistinct = Boolean(season && recent && recent.from > season.from);
  const view = (windowKey === "recent" && recentDistinct ? recent : season) ?? null;

  const lists = useMemo(
    () =>
      view
        ? {
            over: ledger(view.players, "over", position, PER_LIST),
            under: ledger(view.players, "under", position, PER_LIST),
          }
        : null,
    [view, position],
  );

  if (!view || !lists) {
    return <p className="mt-12 text-dim max-w-2xl">{LUCK.empty}</p>;
  }

  // One scale for every dumbbell on the page, so bars compare across lists.
  const scale = Math.max(
    1,
    ...[...lists.over, ...lists.under].flatMap((p) => [p.points, p.xPoints]),
  );

  return (
    <section>
      <div className="rule mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
        <div className="flex items-center gap-3">
          <span className="kicker">Over</span>
          <div className="flex">
            <Toggle pressed={windowKey === "season"} onClick={() => setWindowKey("season")}>
              Season
            </Toggle>
            <Toggle
              pressed={windowKey === "recent" && recentDistinct}
              disabled={!recentDistinct}
              onClick={() => setWindowKey("recent")}
              title={
                recentDistinct
                  ? undefined
                  : fill(LUCK.recentUnavailable, {
                      recent: luck.recentWindow,
                      from: luck.recentWindow + 1,
                    })
              }
            >
              Last {luck.recentWindow}
            </Toggle>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="kicker">Position</span>
          <div className="flex">
            {POSITIONS.map((option) => (
              <Toggle key={option} pressed={position === option} onClick={() => setPosition(option)}>
                {option === "ALL" ? "All" : option}
              </Toggle>
            ))}
          </div>
        </div>

        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          GW{view.from}
          {view.to !== view.from ? `–${view.to}` : ""} · {view.qualifying} players ·{" "}
          {luck.minMinutes}+ min
        </span>
      </div>

      {!recentDistinct && (
        <p className="mt-3 text-xs text-faint">
          {fill(LUCK.recentUnavailable, { recent: luck.recentWindow, from: luck.recentWindow + 1 })}
        </p>
      )}

      <Legend className="mt-8" />

      <div className="mt-6 grid lg:grid-cols-2 gap-x-12 gap-y-12">
        <PlayerList copy={LUCK.over} players={lists.over} scale={scale} side="over" />
        <PlayerList copy={LUCK.under} players={lists.under} scale={scale} side="under" />
      </div>

      <TeamSection teams={view.teams} />

      <Method luck={luck} view={view} />
    </section>
  );
}

function Toggle({
  pressed,
  disabled = false,
  onClick,
  title,
  children,
}: {
  pressed: boolean;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      disabled={disabled}
      title={title}
      className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors disabled:cursor-not-allowed disabled:text-faint disabled:hover:text-faint ${
        pressed ? "bg-lime text-ink border-lime" : "border-line-bright text-dim hover:text-chalk"
      }`}
    >
      {children}
    </button>
  );
}

function Legend({ className }: { className?: string }) {
  return (
    <ul className={`${className} flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-dim`} aria-label="Legend">
      <li className="flex items-center gap-2">
        <Dot colour="var(--color-luck-scored)" />
        Points from goals and assists
      </li>
      <li className="flex items-center gap-2">
        <Dot colour="var(--color-luck-expected)" />
        What the chances were worth
      </li>
    </ul>
  );
}

function Dot({ colour }: { colour: string }) {
  return <span aria-hidden className="inline-block size-2 rounded-full" style={{ background: colour }} />;
}

function PlayerList({
  copy,
  players,
  scale,
  side,
}: {
  copy: { title: string; blurb: string };
  players: LuckPlayer[];
  scale: number;
  side: "over" | "under";
}) {
  return (
    <section>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{copy.title}</h2>
        <p className="text-sm text-dim">{copy.blurb}</p>
      </div>

      {players.length === 0 ? (
        <p className="mt-4 text-sm text-faint">Nobody in this position, yet.</p>
      ) : (
        <ol className="mt-4">
          {players.map((player, index) => (
            <PlayerRow key={player.id} player={player} rank={index + 1} scale={scale} side={side} />
          ))}
        </ol>
      )}
    </section>
  );
}

function PlayerRow({
  player,
  rank,
  scale,
  side,
}: {
  player: LuckPlayer;
  rank: number;
  scale: number;
  side: "over" | "under";
}) {
  const parts = breakdown(player);
  const odds = oneIn(player.p);
  const unusual = player.p < UNUSUAL;
  const doing = side === "over" ? "at least this well" : "this badly or worse";

  return (
    <li className="flex gap-3 py-4 border-b border-line">
      <span className="w-5 shrink-0 pt-0.5 font-mono text-xs text-faint tabular-nums">{rank}</span>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-display font-semibold tracking-tight truncate">
            <PlayerLink id={player.id}>{player.name}</PlayerLink>
          </h3>
          <span className="font-mono text-lg font-bold tabular-nums text-chalk leading-none">
            {signed(player.gap)}
            <span className="ml-1 text-[0.625rem] font-normal text-faint">pts</span>
          </span>
        </div>

        <div className="mt-1 flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
          <Badge teamCode={player.teamCode} team={player.team} size={12} />
          {player.team} · {player.position} · £{player.price.toFixed(1)}m ·{" "}
          {player.ownership.toFixed(1)}% · {player.minutes} min
        </div>

        <dl className="mt-3 grid grid-cols-[4.5rem_1fr_auto] gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
          <dt className="text-dim">Goals</dt>
          <dd>
            <span className="font-bold text-chalk">{player.goals}</span>
            <span className="text-faint"> from </span>
            <span className="text-dim">{player.xg.toFixed(2)} xG</span>
          </dd>
          <dd className="text-right text-dim">{signed(parts.goals)}</dd>

          <dt className="text-dim">Assists</dt>
          <dd>
            <span className="font-bold text-chalk">{player.assists}</span>
            <span className="text-faint"> from </span>
            <span className="text-dim">{player.xa.toFixed(2)} xA</span>
            <span
              className="text-faint"
              title="Scaled up to how generously the game awards assists — see How this works"
            >
              {" "}
              ({player.xaFpl.toFixed(1)} adj.)
            </span>
          </dd>
          <dd className="text-right text-dim">{signed(parts.assists)}</dd>
        </dl>

        <Dumbbell scored={player.points} expected={player.xPoints} scale={scale} />

        <div className="mt-1.5 flex items-baseline justify-between gap-3 font-mono text-[0.625rem] tabular-nums">
          <span className="text-faint">
            {player.points} pts from chances worth {player.xPoints.toFixed(1)}
          </span>
          <span
            className={unusual ? "text-chalk" : "text-faint"}
            title={
              odds === null
                ? undefined
                : `With these chances again, he would do ${doing} about 1 time in ${odds === Infinity ? "never" : odds}.`
            }
          >
            {odds === null ? "Nothing unusual" : odds === Infinity ? "Off the scale" : `1 in ${odds}`}
          </span>
        </div>
      </div>
    </li>
  );
}

/**
 * Expected and scored on one line: two dots and the gap between them.
 *
 * Numbers sit beside it in the row, so the picture never has to be read on its
 * own; it is there to make the size of a gap visible at a glance down a list.
 */
function Dumbbell({ scored, expected, scale }: { scored: number; expected: number; scale: number }) {
  const at = (value: number) => `${Math.min(Math.max(value / scale, 0), 1) * 100}%`;
  const low = Math.min(scored, expected);
  const high = Math.max(scored, expected);

  return (
    <div
      className="relative mt-3 h-3"
      aria-hidden
      title={`Scored ${scored} · chances worth ${expected.toFixed(1)}`}
    >
      <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
      <div
        className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-line-bright"
        style={{ left: at(low), width: `calc(${at(high)} - ${at(low)})` }}
      />
      <span
        className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-ink"
        style={{ left: at(expected), background: "var(--color-luck-expected)" }}
      />
      <span
        className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-ink"
        style={{ left: at(scored), background: "var(--color-luck-scored)" }}
      />
    </div>
  );
}

function TeamSection({ teams }: { teams: LuckTeam[] }) {
  const ends = standouts(teams);
  const [sort, setSort] = useState<{ key: TeamSortKey; direction: "asc" | "desc" }>({
    key: "gap",
    direction: "desc",
  });
  const sorted = sortTeams(teams, sort.key, sort.direction);

  // First click on a column goes its natural way; a second click reverses.
  function sortBy(key: TeamSortKey) {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: TEAM_SORTS[key].first },
    );
  }
  const xgcRanks = teams.map((t) => t.rankXgc);
  const csRanks = teams.map((t) => t.rankCleanSheets);

  const line = (team: LuckTeam) =>
    fill(LUCK.teams.standout, {
      team: team.name,
      cs: team.cleanSheets,
      sheets: team.cleanSheets === 1 ? "sheet" : "sheets",
      xcs: team.xCleanSheets.toFixed(1),
      rankCs: rankLabel(team.rankCleanSheets, csRanks),
      rankXgc: rankLabel(team.rankXgc, xgcRanks),
    });

  return (
    <section className="mt-16">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{LUCK.teams.title}</h2>
        <p className="text-sm text-dim max-w-2xl">{LUCK.teams.blurb}</p>
      </div>

      {ends && (
        <ul className="mt-5 space-y-1.5 max-w-3xl">
          {[ends.lucky, ends.unlucky].map((team) => (
            <li key={team.team} className="flex gap-2 text-sm leading-snug">
              <span className="text-lime shrink-0" aria-hidden>
                —
              </span>
              <span className="text-dim">{line(team)}</span>
            </li>
          ))}
        </ul>
      )}

      <div tabIndex={0} className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[40rem] border-collapse">
          <thead>
            <tr>
              {(Object.keys(TEAM_SORTS) as TeamSortKey[]).map((key) => (
                <SortTh
                  key={key}
                  label={TEAM_SORTS[key].label}
                  active={sort.key === key}
                  direction={sort.direction}
                  align={key === "name" ? "left" : "right"}
                  onClick={() => sortBy(key)}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((team) => {
              const odds = oneIn(team.p);
              return (
                <tr key={team.team} className="hover:bg-ink-raised transition-colors">
                  <th scope="row" className="text-left py-2 pr-4 border-b border-line">
                    <span className="flex items-center gap-2 font-display font-semibold text-sm tracking-tight">
                      <Badge teamCode={team.code} team={team.team} size={16} />
                      {team.name}
                    </span>
                  </th>
                  <Td dim>{team.played}</Td>
                  <Td strong>{team.cleanSheets}</Td>
                  <Td dim>{team.xCleanSheets.toFixed(1)}</Td>
                  <Td strong>{signed(team.gap)}</Td>
                  <Td dim>{rankLabel(team.rankCleanSheets, csRanks)}</Td>
                  <Td dim>{team.xgcPerMatch.toFixed(2)}</Td>
                  <Td dim>{rankLabel(team.rankXgc, xgcRanks)}</Td>
                  <Td dim>{team.conceded}</Td>
                  <Td faint={odds === null}>
                    {odds === null ? "—" : odds === Infinity ? "Off the scale" : `1 in ${odds}`}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SortTh({
  label,
  active,
  direction,
  align,
  onClick,
}: {
  label: string;
  active: boolean;
  direction: "asc" | "desc";
  align: "left" | "right";
  onClick: () => void;
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}
      className={`${align === "left" ? "text-left" : "text-right"} py-2 px-2 first:pl-0 border-b border-line whitespace-nowrap`}
    >
      <button
        type="button"
        onClick={onClick}
        className={`kicker inline-flex items-center gap-1 transition-colors hover:text-chalk ${active ? "!text-lime" : ""}`}
      >
        {label}
        <span aria-hidden className="text-[0.5rem]">
          {active ? (direction === "asc" ? "▲" : "▼") : ""}
        </span>
      </button>
    </th>
  );
}

function Td({
  children,
  strong = false,
  dim = false,
  faint = false,
}: {
  children: React.ReactNode;
  strong?: boolean;
  dim?: boolean;
  faint?: boolean;
}) {
  const tone = strong ? "text-chalk font-bold" : faint ? "text-faint" : dim ? "text-dim" : "";
  return (
    <td className={`text-right py-2 px-2 border-b border-line font-mono text-sm tabular-nums whitespace-nowrap ${tone}`}>
      {children}
    </td>
  );
}

function Method({ luck, view }: { luck: Luck; view: LuckWindow }) {
  const values = methodValues(luck, view);

  return (
    <details className="mt-16 border-t border-line-bright pt-6 group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
        <span className="font-display text-2xl font-black tracking-[-0.03em]">{LUCK.methodTitle}</span>
        <span aria-hidden className="font-mono text-lime transition-transform group-open:rotate-45">
          +
        </span>
      </summary>

      <div className="mt-8 grid gap-x-12 gap-y-8 lg:grid-cols-2">
        {LUCK.method.map((section) => (
          <div key={section.heading}>
            <h3 className="kicker">{section.heading}</h3>
            <p className="mt-2 text-sm text-dim leading-relaxed max-w-prose">
              {fill(section.body, values)}
            </p>
          </div>
        ))}
        {/* The page's caveat and small print live here too: one method
            section per page, not a second "How this works" under it. */}
        {PAGES.luck.note && (
          <div>
            <h3 className="kicker">Reading it</h3>
            <p className="mt-2 text-sm text-dim leading-relaxed max-w-prose">
              <span className="text-chalk">{PAGES.luck.note.lead}</span> {PAGES.luck.note.body}
            </p>
          </div>
        )}
        <div>
          <h3 className="kicker">Scoring</h3>
          <p className="mt-2 text-sm text-dim leading-relaxed max-w-prose">
            {fill(PAGES.luck.footnote ?? "", { minMinutes: luck.minMinutes })}
          </p>
        </div>
      </div>

      <div className="mt-12 rounded-lg border border-line bg-ink-raised p-4 sm:p-6">
        <LuckChart deciles={luck.evidence.deciles} title={LUCK.chart.title} />
        <p className="mt-4 text-xs text-faint max-w-2xl">{LUCK.chart.caption}</p>
      </div>
    </details>
  );
}
