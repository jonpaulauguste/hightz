"use client";

import { useMemo, useRef, useState } from "react";

import { Badge } from "@/components/crest";
import { FDR_LABEL, FDR_STYLE, fdrStyle } from "@/lib/fdr";
import type { TickerCell } from "@/lib/types";
import { useArrival } from "@/lib/use-arrival";
import { useFlip } from "@/lib/use-flip";

export interface TickerRow {
  short: string;
  name: string;
  /** Club asset code for the badge. */
  code: number;
  /** One entry per gameweek in `gameweeks`. Empty = blank, 2+ = double. */
  cells: TickerCell[][];
}

type SortMode = "easiest" | "hardest" | "alpha";

const RANGES = [3, 5, 8, 10] as const;

/**
 * Teams x gameweeks difficulty grid.
 *
 * The two things this has to get right that naive tickers do not: blanks (a
 * team with no fixture) and doubles (two fixtures in one gameweek) both render
 * as distinct, legible states rather than collapsing to a single cell.
 */
export function FixtureTicker({
  rows,
  gameweeks,
}: {
  rows: TickerRow[];
  gameweeks: number[];
}) {
  const [range, setRange] = useState<number>(5);
  const [sort, setSort] = useState<SortMode>("easiest");

  const visibleGameweeks = useMemo(() => gameweeks.slice(0, range), [gameweeks, range]);

  const ranked = useMemo(() => {
    const withScore = rows.map((row) => {
      const scores = row.cells.slice(0, range).map((cells) => {
        // A blank is the worst outcome for a manager, not a neutral one.
        if (cells.length === 0) return 5;
        return cells.reduce((sum, c) => sum + c.difficulty, 0) / cells.length;
      });
      const score = scores.reduce((a, b) => a + b, 0) / (scores.length || 1);
      return { ...row, score };
    });

    return withScore.sort((a, b) => {
      if (sort === "alpha") return a.short.localeCompare(b.short);
      return sort === "easiest" ? a.score - b.score : b.score - a.score;
    });
  }, [rows, range, sort]);

  // Reordering slides each club to its new row rather than reshuffling.
  const body = useRef<HTMLTableSectionElement>(null);
  useFlip(body, `${sort}|${range}`);

  // Where the range last grew from, so only newly added columns arrive.
  // Columns already on screen keep their element, so they never replay.
  const arriving = useArrival("ticker");
  const [lastRange, setLastRange] = useState(range);
  const [widenedFrom, setWidenedFrom] = useState(range);
  if (range !== lastRange) {
    setLastRange(range);
    setWidenedFrom(lastRange);
  }

  return (
    <section>
      {/* Controls sit on a rule, not in a floating toolbar. */}
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-4 py-4">
        <Control label="Next">
          {RANGES.map((n) => (
            <Toggle key={n} active={range === n} onClick={() => setRange(n)}>
              {n}
            </Toggle>
          ))}
        </Control>

        <Control label="Order">
          <Toggle active={sort === "easiest"} onClick={() => setSort("easiest")}>
            Easiest
          </Toggle>
          <Toggle active={sort === "hardest"} onClick={() => setSort("hardest")}>
            Hardest
          </Toggle>
          <Toggle active={sort === "alpha"} onClick={() => setSort("alpha")}>
            A–Z
          </Toggle>
        </Control>

        <div className="flex items-center gap-3 ml-auto">
          <span className="kicker">Difficulty</span>
          <div className="flex">
            {[1, 2, 3, 4, 5].map((d) => (
              <span
                key={d}
                title={FDR_LABEL[d]}
                className={`${FDR_STYLE[d]} font-mono text-[0.625rem] font-bold w-6 h-5 grid place-items-center`}
              >
                {d}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rule">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 bg-ink text-left px-3 py-3 border-b border-r border-line min-w-[7rem]"
              >
                <span className="kicker">Team</span>
              </th>
              {visibleGameweeks.map((gw) => (
                <th
                  key={gw}
                  scope="col"
                  className="border-b border-line px-1 py-3 min-w-[4.5rem]"
                >
                  <span className="kicker">GW{gw}</span>
                </th>
              ))}
              <th scope="col" className="border-b border-l border-line px-3 py-3 min-w-[4rem]">
                <span className="kicker">Avg</span>
              </th>
            </tr>
          </thead>
          <tbody ref={body}>
            {ranked.map((row) => (
              <tr key={row.short} data-flip={row.short} className="group">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-ink group-hover:bg-ink-raised text-left px-3 py-2 border-b border-r border-line transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Badge teamCode={row.code} team={row.name} size={18} />
                    <span className="min-w-0">
                      <span className="block font-display font-bold text-sm tracking-tight">
                        {row.short}
                      </span>
                      <span className="hidden lg:block text-[0.6875rem] text-faint truncate max-w-[8rem]">
                        {row.name}
                      </span>
                    </span>
                  </span>
                </th>

                {row.cells.slice(0, range).map((cells, i) => (
                  <td key={visibleGameweeks[i]} className="border-b border-line p-0.5 align-top">
                    {/* Cells sweep in left to right, the way the gameweeks run,
                        when the table first lands; after that only columns
                        added by widening the range sweep in. A re-sort or a
                        revisit does not replay it. */}
                    <div
                      className={arriving || i >= widenedFrom ? "hz-arrive" : undefined}
                      style={{ "--i": i * 2 } as React.CSSProperties}
                    >
                      {cells.length === 0 ? (
                        <div className="h-9 grid place-items-center border border-dashed border-line-bright">
                          <span className="font-mono text-[0.625rem] text-faint">BLANK</span>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          {cells.map((cell, j) => (
                            <div
                              key={j}
                              className={`${fdrStyle(cell.difficulty)} ${
                                cells.length > 1 ? "h-[1.0625rem]" : "h-9"
                              } grid place-items-center px-1`}
                              title={`${cell.isHome ? "Home" : "Away"} v ${cell.opponent} — ${FDR_LABEL[cell.difficulty]}`}
                            >
                              {/* No badge here on purpose: the fill already carries
                                  difficulty, and a crest on top of saturated colour
                                  fights it. Identity lives in the club column. */}
                              <span className="font-mono text-[0.6875rem] font-bold leading-none tracking-tight">
                                {cell.isHome
                                  ? cell.opponent.toUpperCase()
                                  : cell.opponent.toLowerCase()}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </td>
                ))}

                <td className="border-b border-l border-line px-3 text-center">
                  <span className="font-mono text-sm font-bold tabular-nums">
                    {row.score.toFixed(2)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-4 text-xs text-faint max-w-2xl leading-relaxed">
        Difficulty is the FPL fixture difficulty rating. Blanks count as 5 in the average,
        because a gameweek without a fixture is the worst outcome for your squad, not a
        neutral one. Doubles show both fixtures stacked and average their two ratings.
      </p>
    </section>
  );
}

function Control({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="kicker">{label}</span>
      <div className="flex" data-glide>
        {children}
      </div>
    </div>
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
      className={`font-mono text-xs font-medium px-2.5 py-1 border transition-colors ${
        active
          ? "bg-lime text-ink border-lime"
          : "border-line-bright text-dim hover:text-chalk hover:border-faint"
      } -ml-px first:ml-0`}
    >
      {children}
    </button>
  );
}
