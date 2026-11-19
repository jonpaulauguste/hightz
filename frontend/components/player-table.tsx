"use client";

import { ChevronDown } from "lucide-react";
import { Fragment, useMemo, useRef, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerDetail } from "@/components/player-detail";
import type { Player, Position, TickerCell } from "@/lib/types";
import { applySeasonTotals } from "@/lib/season";
import { useArrival } from "@/lib/use-arrival";
import { useNow } from "@/lib/use-now";
import { useFlip } from "@/lib/use-flip";
import { type Packed, unpack } from "@/lib/packed";

const POSITIONS: Position[] = ["GKP", "DEF", "MID", "FWD"];

interface Column {
  key: keyof Row;
  label: string;
  /** Column heading tooltip — these abbreviations are not obvious to everyone. */
  hint: string;
  format?: (value: number) => string;
  /** Hide below this breakpoint to keep the table readable on a phone. */
  hideBelow?: "sm" | "md" | "lg" | "xl";
}

const COLUMNS: Column[] = [
  { key: "price", label: "£", hint: "Current price in millions", format: (v) => v.toFixed(1) },
  {
    key: "proj5",
    label: "Proj 5",
    hint: "Expected points over the next five gameweeks, from the Scout's model, discounted for injury doubts.",
    format: (v) => v.toFixed(1),
  },
  { key: "total_points", label: "Pts", hint: "Total points this season" },
  { key: "points_per_game", label: "PPG", hint: "Points per game", format: (v) => v.toFixed(1) },
  { key: "minutes", label: "Mins", hint: "Minutes played", hideBelow: "sm" },
  { key: "starts", label: "Starts", hint: "Matches started", hideBelow: "lg" },
  {
    key: "expected_goals",
    label: "xG",
    hint: "Expected goals — chance quality, not outcome",
    format: (v) => v.toFixed(1),
    hideBelow: "md",
  },
  {
    key: "expected_assists",
    label: "xA",
    hint: "Expected assists",
    format: (v) => v.toFixed(1),
    hideBelow: "md",
  },
  {
    key: "expected_goals_per_90",
    label: "xG/90",
    hint: "Expected goals per 90 minutes — fairer than a raw total",
    format: (v) => v.toFixed(2),
    hideBelow: "xl",
  },
  {
    key: "defensive_contribution",
    label: "DefC",
    hint: "Defensive contribution: tackles, recoveries, blocks",
    hideBelow: "xl",
  },
  {
    key: "selected_by_percent",
    label: "Own",
    hint: "Percentage of managers who own this player",
    format: (v) => `${v.toFixed(1)}%`,
    hideBelow: "sm",
  },
];

const HIDE_CLASS: Record<string, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};

/** Availability is the first thing to check and the easiest to miss. */
function statusMark(player: Row) {
  if (player.status === "a") return null;
  const chance = player.chance_of_playing_next_round;
  const label =
    player.status === "i"
      ? "Injured"
      : player.status === "s"
        ? "Suspended"
        : player.status === "d"
          ? `Doubtful${chance !== null ? ` — ${chance}%` : ""}`
          : "Unavailable";
  return (
    <span role="img"
      title={player.news || label}
      className="ml-1.5 inline-block align-middle size-1.5 bg-flare"
      aria-label={label}
    />
  );
}

/** Players with the projection flattened to a sortable scalar. */
type Row = Player & { proj5: number };

/**
 * Rows drawn at a time. Each row is ~30 cells, so all 250 the table used to
 * draw came to 8,000 DOM nodes and half a second of layout on every visit —
 * for a table almost everyone reads the top of. More are one click away.
 */
const PAGE = 50;

export function PlayerTable({
  players: packed,
  teams,
  fixturesByTeam,
}: {
  players: Packed<Player>;
  teams: string[];
  /** club short name -> upcoming fixtures, for the expanded row. */
  fixturesByTeam?: Record<string, TickerCell[][]>;
}) {
  // Which row is open. Only one at a time — several expanded rows at once
  // makes the table impossible to scan, which is the whole point of it.
  const [expanded, setExpanded] = useState<number | null>(null);
  // The same live overlay as the Leaders view, so the two never disagree
  // about a total in the hour after a goal. No polling: one fetch on load.
  const now = useNow();
  const players = useMemo(
    () => applySeasonTotals(unpack(packed), now?.players ?? null),
    [packed, now],
  );
  const rows: Row[] = useMemo(
    // proj runs ten gameweeks ahead for the planner; this column is the next five.
    () => players.map((p) => ({ ...p, proj5: (p.proj ?? []).slice(0, 5).reduce((a, b) => a + b, 0) })),
    [players],
  );

  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<Position | "ALL">("ALL");
  const [team, setTeam] = useState("ALL");
  const [sortKey, setSortKey] = useState<keyof Row>("proj5");
  const [ascending, setAscending] = useState(false);

  // Re-sorting moves the rows that stay to their new places.
  const body = useRef<HTMLTableSectionElement>(null);
  useFlip(body, `${String(sortKey)}|${ascending}`);
  const arriving = useArrival("players");

  // How many rows to draw, remembered per filter-and-sort combination: change
  // either and the table starts again from the top of the new order.
  const view = `${query}|${position}|${team}|${String(sortKey)}|${ascending}`;
  const [paging, setPaging] = useState({ view, rows: PAGE });
  const limit = paging.view === view ? paging.rows : PAGE;

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();

    const filtered = rows.filter((p) => {
      if (position !== "ALL" && p.position !== position) return false;
      if (team !== "ALL" && p.team !== team) return false;
      if (!needle) return true;
      return (
        p.web_name.toLowerCase().includes(needle) ||
        p.full_name.toLowerCase().includes(needle) ||
        p.team.toLowerCase().includes(needle)
      );
    });

    return filtered.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const diff = typeof av === "number" && typeof bv === "number"
        ? av - bv
        : String(av).localeCompare(String(bv));
      return ascending ? diff : -diff;
    });
  }, [rows, query, position, team, sortKey, ascending]);

  function toggleSort(key: keyof Row) {
    if (key === sortKey) {
      setAscending((v) => !v);
    } else {
      setSortKey(key);
      setAscending(false);
    }
  }

  return (
    <section>
      {/* Filters sit on a rule. Inputs are square and flat — no pills. */}
      <div className="rule flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search player or club"
          aria-label="Search players"
          className="bg-ink-raised border border-line-bright px-3 py-1.5 text-sm w-full sm:w-64 placeholder:text-faint focus:border-lime focus:outline-none"
        />

        <div className="flex items-center gap-3">
          <span className="kicker">Position</span>
          <div className="flex" data-glide>
            <Toggle active={position === "ALL"} onClick={() => setPosition("ALL")}>
              All
            </Toggle>
            {POSITIONS.map((p) => (
              <Toggle key={p} active={position === p} onClick={() => setPosition(p)}>
                {p}
              </Toggle>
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
          {visible.length} of {rows.length}
        </span>
      </div>

      <div tabIndex={0} className="overflow-x-auto rule">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 bg-ink text-left px-3 py-3 border-b border-r border-line w-full min-w-[10rem]"
              >
                <span className="kicker">Player</span>
              </th>
              {COLUMNS.map((col) => (
                <th
                  key={String(col.key)}
                  scope="col"
                  title={col.hint}
                  aria-sort={
                    sortKey === col.key ? (ascending ? "ascending" : "descending") : "none"
                  }
                  className={`border-b border-line px-2 py-0 text-right ${
                    col.hideBelow ? HIDE_CLASS[col.hideBelow] : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(col.key)}
                    className={`w-full text-right py-3 pr-1 transition-colors ${
                      sortKey === col.key ? "text-lime" : "text-faint hover:text-chalk"
                    }`}
                  >
                    {/* The chevron hangs in the gutter to the right of the
                        label and takes no room, so it can neither widen a
                        column nor push a heading onto another line, and every
                        heading's right edge stays level with the figures
                        beneath it. */}
                    <span className="relative inline-block">
                      <ChevronDown
                        aria-hidden
                        size={10}
                        strokeWidth={2.5}
                        className={`absolute -right-3 top-1/2 -translate-y-1/2 transition-[transform,opacity] duration-200 ${
                          sortKey === col.key ? "opacity-100" : "opacity-0"
                        } ${sortKey === col.key && ascending ? "rotate-180" : ""}`}
                      />
                      <span className="kicker !text-current">{col.label}</span>
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body}>
            {visible.slice(0, limit).map((player, index) => (
              <Fragment key={player.id}>
              <tr
                data-flip={player.id}
                style={{ "--i": index } as React.CSSProperties}
                onClick={() => setExpanded(expanded === player.id ? null : player.id)}
                className={`${arriving ? "hz-arrive" : ""} group cursor-pointer transition-colors ${
                  expanded === player.id ? "bg-ink-raised" : "hover:bg-ink-raised"
                }`}
              >
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-ink group-hover:bg-ink-raised text-left px-3 py-2 border-b border-r border-line transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <PlayerPhoto playerCode={player.code} name={player.web_name} size={26} />
                    <div className="min-w-0">
                      {/* The row opens on a click anywhere; this button is the
                          same control for keyboards and screen readers. Its
                          click bubbles to the row, which does the toggling. */}
                      <button
                        type="button"
                        aria-expanded={expanded === player.id}
                        className="block font-display font-semibold text-sm tracking-tight truncate max-w-[11rem] text-left"
                      >
                        {player.web_name}
                        {statusMark(player)}
                      </button>
                      <div className="flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
                        <Badge teamCode={player.team_code} team={player.team} size={12} />
                        {player.team} · {player.position}
                      </div>
                    </div>
                  </div>
                </th>
                {COLUMNS.map((col) => {
                  const raw = player[col.key];
                  const value = typeof raw === "number" ? raw : 0;
                  return (
                    <td
                      key={String(col.key)}
                      className={`border-b border-line px-3 py-2 text-right whitespace-nowrap ${
                        col.hideBelow ? HIDE_CLASS[col.hideBelow] : ""
                      }`}
                    >
                      <span
                        className={`font-mono text-sm tabular-nums ${
                          sortKey === col.key ? "text-chalk" : "text-dim"
                        }`}
                      >
                        {col.format ? col.format(value) : value}
                      </span>
                    </td>
                  );
                })}
              </tr>

              {expanded === player.id && (
                <tr>
                  <td colSpan={COLUMNS.length + 1} className="p-0">
                    <div className="hz-unfold">
                      <PlayerDetail
                        player={player}
                        allPlayers={players}
                        fixtures={fixturesByTeam?.[player.team]}
                      />
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {visible.length === 0 && (
        <p className="py-12 text-center text-dim text-sm">
          Nothing matches that. Try a different spelling or clear the filters.
        </p>
      )}
      {visible.length > limit && (
        <div className="mt-4 flex items-center gap-4">
          <button
            type="button"
            onClick={() => setPaging({ view, rows: limit + PAGE })}
            className="font-mono text-xs px-3 py-1.5 border border-line-bright text-dim hover:text-chalk hover:border-lime transition-colors"
          >
            Show {Math.min(PAGE, visible.length - limit)} more
          </button>
          <span className="font-mono text-xs text-faint tabular-nums">
            {limit} of {visible.length}
          </span>
        </div>
      )}
    </section>
  );
}

function Toggle({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`font-mono text-xs font-medium px-2.5 py-1 border transition-colors -ml-px first:ml-0 ${
        active
          ? "bg-lime text-ink border-lime"
          : "border-line-bright text-dim hover:text-chalk hover:border-faint"
      }`}
    >
      {children}
    </button>
  );
}
