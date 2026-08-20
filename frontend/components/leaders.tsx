"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import type { Player, Position } from "@/lib/types";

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

export function Leaders({ players }: { players: Player[] }) {
  const [position, setPosition] = useState<Position | "ALL">("ALL");

  const pool = useMemo(
    () => (position === "ALL" ? players : players.filter((p) => p.position === position)),
    [players, position],
  );

  const boards = useMemo(
    () =>
      BOARDS.map((board) => ({
        board,
        rows: [...pool]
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
        // A board of zeros is not a leaderboard. Goalkeepers have no assists
        // and midfielders have no saves; those boards simply do not apply.
        .filter(({ board, rows }) => rows.length > 0 && board.get(rows[0]) > 0),
    [pool],
  );

  return (
    <section>
      <div className="rule flex flex-wrap items-center gap-3 py-4">
        <span className="kicker">Position</span>
        <div className="flex">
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
        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          {pool.length} players
        </span>
      </div>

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
                    <span className="block font-display font-semibold text-sm tracking-tight truncate">
                      {player.web_name}
                    </span>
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
