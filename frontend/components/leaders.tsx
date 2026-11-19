"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { applySeasonTotals } from "@/lib/season";
import type { Player, Position } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { type Packed, unpack } from "@/lib/packed";

/** One leaderboard: what it measures and how to show it. */
interface Board {
  key: string;
  label: string;
  get: (player: Player) => number;
  format: (value: number) => string;
}

const int = (v: number) => Math.round(v).toLocaleString("en-GB");
const one = (v: number) => v.toFixed(1);
const two = (v: number) => v.toFixed(2);

/**
 * The boards, in the order a manager would look for them.
 *
 * Raw season totals rather than per-90 rates. A per-90 leaderboard is topped
 * by someone who came on twice and scored, which is a different and much less
 * interesting fact than who has actually scored the most goals. The per-90
 * view already exists on Explore, where you can put two of them on the axes.
 */
const BOARDS: Board[] = [
  { key: "points", label: "Points", get: (p) => p.total_points, format: int },
  { key: "goals", label: "Goals", get: (p) => p.goals_scored, format: int },
  { key: "assists", label: "Assists", get: (p) => p.assists, format: int },
  {
    key: "involvements",
    label: "Goal involvements",
    get: (p) => p.goals_scored + p.assists,
    format: int,
  },
  { key: "xg", label: "Expected goals", get: (p) => p.expected_goals, format: two },
  { key: "xa", label: "Expected assists", get: (p) => p.expected_assists, format: two },
  { key: "bonus", label: "Bonus points", get: (p) => p.bonus, format: int },
  { key: "bps", label: "Bonus points system", get: (p) => p.bps, format: int },
  { key: "clean_sheets", label: "Clean sheets", get: (p) => p.clean_sheets, format: int },
  { key: "saves", label: "Saves", get: (p) => p.saves, format: int },
  {
    key: "defensive",
    label: "Defensive contributions",
    get: (p) => p.defensive_contribution,
    format: int,
  },
  {
    key: "value",
    label: "Points per million",
    get: (p) => (p.price > 0 ? p.total_points / p.price : 0),
    format: one,
  },
  {
    key: "owned",
    label: "Most owned",
    get: (p) => p.selected_by_percent,
    format: (v) => `${v.toFixed(1)}%`,
  },
];

const POSITIONS: Array<Position | "ALL"> = ["ALL", "GKP", "DEF", "MID", "FWD"];
const TOP_N = 5;
const REFRESH_MS = 60_000;

export function Leaders({ players: packed }: { players: Packed<Player> }) {
  const players = useMemo(() => unpack(packed), [packed]);
  const [position, setPosition] = useState<Position | "ALL">("ALL");
  const now = useNow(REFRESH_MS);

  // The static export is rebuilt on a schedule, so during a gameweek it is
  // behind. These boards are the most visibly wrong place for that — an hour
  // after a 3-0 the scorers should be on the goals board — so live totals are
  // laid over the top as soon as they arrive.
  const current = useMemo(
    () => applySeasonTotals(players, now?.players ?? null),
    [players, now],
  );

  const pool = useMemo(
    () => (position === "ALL" ? current : current.filter((p) => p.position === position)),
    [current, position],
  );

  const boards = useMemo(
    () =>
      BOARDS.map((board) => ({
        board,
        rows: pool
          // Nobody on zero. Three players have scored in the whole season so
          // far; padding the goals board out to five with a pair of noughts
          // says nothing and reads like a bug.
          .filter((player) => board.get(player) > 0)
          // Ties broken by points, then by name, so the order is stable rather
          // than whatever the input happened to be.
          .sort(
            (a, b) =>
              board.get(b) - board.get(a) ||
              b.total_points - a.total_points ||
              a.web_name.localeCompare(b.web_name),
          )
          .slice(0, TOP_N),
      }))
        // Goalkeepers have no assists and midfielders have no saves; a board
        // with nobody on it simply does not apply.
        .filter(({ rows }) => rows.length > 0),
    [pool],
  );

  const inPlay = (now?.fixtures ?? []).some((f) => f.started && !f.finished);

  return (
    <section>
      <div className="rule flex flex-wrap items-center gap-3 py-4">
        <span className="kicker">Position</span>
        <div className="flex" data-glide>
          {POSITIONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setPosition(option)}
              aria-pressed={position === option}
              className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 transition-colors ${
                position === option
                  ? "bg-lime text-ink border-lime"
                  : "border-line-bright text-dim hover:text-chalk"
              }`}
            >
              {option === "ALL" ? "All" : option}
            </button>
          ))}
        </div>
        <span className="ml-auto flex items-center gap-3 font-mono text-xs text-faint tabular-nums">
          {inPlay && (
            <span className="flex items-center gap-1.5 text-lime">
              <span className="h-1.5 w-1.5 bg-lime animate-pulse" aria-hidden />
              Live
            </span>
          )}
          {pool.length} players
        </span>
      </div>

      {boards.length === 0 && (
        <p className="mt-10 text-dim">
          Nothing to rank yet — the season has not produced a goal, an assist or a clean
          sheet so far. The boards fill up as the first matches are played.
        </p>
      )}

      <div className="mt-8 grid gap-x-10 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
        {boards.map(({ board, rows }) => (
          <div key={board.key}>
            <h2 className="kicker border-b border-line-bright pb-2">{board.label}</h2>
            <ol className="mt-1">
              {rows.map((player, index) => (
                <li
                  key={player.id}
                  className="flex items-center gap-3 py-2 border-b border-line last:border-0"
                >
                  <span className="font-mono text-xs text-faint tabular-nums w-4">
                    {index + 1}
                  </span>

                  <PlayerPhoto playerCode={player.code} name={player.web_name} size={26} />

                  <span className="min-w-0 flex-1">
                    <PlayerLink id={player.id} className="block font-display font-semibold text-sm tracking-tight truncate">
                      {player.web_name}
                    </PlayerLink>
                    <span className="flex items-center gap-1 font-mono text-[0.625rem] text-faint">
                      <Badge teamCode={player.team_code} team={player.team} size={11} />
                      {player.team} · {player.position}
                    </span>
                  </span>

                  <span
                    className={`font-mono tabular-nums ${
                      index === 0 ? "text-lime font-bold" : "text-chalk"
                    }`}
                  >
                    {board.format(board.get(player))}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}
