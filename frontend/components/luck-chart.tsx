"use client";

import { useEffect, useRef, useState } from "react";

import type { LuckDecile } from "@/lib/types";

/**
 * The luck page's evidence: what players scored, what their chances were
 * worth, and what they scored next — grouped by how lucky they had been.
 *
 * The story is in the shapes. "Scored" climbs steeply from the unluckiest
 * tenth to the luckiest, because that is how the groups were made. "Next" is
 * nearly flat and sits on top of "expected": the following six gameweeks
 * follow the chances, not the goals.
 *
 * Drawn in real pixels from the measured width rather than a scaled viewBox,
 * so the axis text is the same size on a phone as on a monitor. Colours are
 * the three --color-luck-* tokens, validated as a set for this surface.
 */

const HEIGHT = 300;
const PAD = { top: 20, right: 88, bottom: 52, left: 44 };
/** Below this width, end labels would crowd the plot; the legend carries identity. */
const NARROW = 420;
/** End labels closer than this would collide, so they are dropped, not nudged. */
const LABEL_GAP = 14;

const SERIES = [
  { key: "pts90", label: "Scored", long: "Scored, first six", colour: "var(--color-luck-scored)" },
  {
    key: "xpts90",
    label: "Expected",
    long: "Chances were worth",
    colour: "var(--color-luck-expected)",
  },
  // Its own token, not --color-luck-next: this chart needs every pair of
  // lines distinguishable, and green beside orange is not (see globals.css).
  { key: "pts90_next", label: "Next six", long: "Scored, next six", colour: "var(--color-luck-next-line)" },
] as const;

type SeriesKey = (typeof SERIES)[number]["key"];

/** Two decimals, without the "-0.00" a tiny negative rounds to. */
function twoPlaces(value: number): string {
  const text = value.toFixed(2);
  return Number(text) === 0 ? "0.00" : text;
}

export function LuckChart({ deciles, title }: { deciles: LuckDecile[]; title: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (deciles.length === 0) return null;

  const narrow = width < NARROW;
  const pad = { ...PAD, right: narrow ? 16 : PAD.right };
  const plotWidth = Math.max(width - pad.left - pad.right, 1);
  const plotHeight = HEIGHT - pad.top - pad.bottom;

  const peak = Math.max(...deciles.flatMap((d) => SERIES.map((s) => d[s.key])));
  const yMax = Math.ceil(peak / 2) * 2;
  const ticks = Array.from({ length: yMax / 2 + 1 }, (_, i) => i * 2);

  const x = (i: number) => pad.left + (deciles.length === 1 ? 0 : (i / (deciles.length - 1)) * plotWidth);
  const y = (value: number) => pad.top + plotHeight - (value / yMax) * plotHeight;

  const last = deciles.length - 1;
  const ends = SERIES.map((s) => ({ ...s, y: y(deciles[last][s.key as SeriesKey]) }));
  const crowded = ends.some((a, i) => ends.some((b, j) => i < j && Math.abs(a.y - b.y) < LABEL_GAP));
  const showEnds = !narrow && !crowded;

  function nearest(clientX: number, rect: DOMRect): number {
    const position = ((clientX - rect.left - pad.left) / plotWidth) * last;
    return Math.min(Math.max(Math.round(position), 0), last);
  }

  const point = active === null ? null : deciles[active];
  // The tooltip goes in whichever half of the plot the lines are not in at
  // that point, so it never covers the values it is describing.
  const dataHigh =
    point !== null &&
    y(Math.max(...SERIES.map((s) => point[s.key as SeriesKey]))) < pad.top + plotHeight / 2;

  return (
    <figure>
      <figcaption className="font-display font-bold tracking-tight">{title}</figcaption>

      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-dim" aria-label="Legend">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span aria-hidden className="inline-block w-4 h-0.5 rounded-full" style={{ background: s.colour }} />
            {s.long}
          </li>
        ))}
      </ul>

      <div ref={frame} className="relative mt-4">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${title}. The luckiest tenth scored ${deciles[last].pts90.toFixed(1)} points per 90, their chances were worth ${deciles[last].xpts90.toFixed(1)}, and they scored ${deciles[last].pts90_next.toFixed(1)} next.`}
          tabIndex={0}
          className="block outline-none focus-visible:ring-1 focus-visible:ring-lime"
          onPointerMove={(e) => setActive(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((current) => current ?? last)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setActive((c) => Math.max((c ?? last) - 1, 0));
            if (e.key === "ArrowRight") setActive((c) => Math.min((c ?? 0) + 1, last));
          }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={pad.left + plotWidth}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--color-line)"
                strokeWidth={1}
              />
              <text x={pad.left - 10} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-faint font-mono text-[11px]">
                {tick}
              </text>
            </g>
          ))}

          {deciles.map((d, i) => (
            <text
              key={d.decile}
              x={x(i)}
              y={pad.top + plotHeight + 18}
              textAnchor="middle"
              className="fill-faint font-mono text-[11px] tabular-nums"
            >
              {i + 1}
            </text>
          ))}
          <text x={pad.left} y={HEIGHT - 8} className="fill-dim text-[11px]">
            ← Unluckiest tenth
          </text>
          <text x={pad.left + plotWidth} y={HEIGHT - 8} textAnchor="end" className="fill-dim text-[11px]">
            Luckiest tenth →
          </text>

          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={pad.top}
              y2={pad.top + plotHeight}
              stroke="var(--color-line-bright)"
              strokeWidth={1}
            />
          )}

          {SERIES.map((s) => (
            <g key={s.key}>
              <polyline
                points={deciles.map((d, i) => `${x(i)},${y(d[s.key as SeriesKey])}`).join(" ")}
                fill="none"
                stroke={s.colour}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {deciles.map((d, i) => (
                <circle
                  key={d.decile}
                  cx={x(i)}
                  cy={y(d[s.key as SeriesKey])}
                  r={active === i ? 5 : 4}
                  fill={s.colour}
                  stroke="var(--color-ink-raised)"
                  strokeWidth={2}
                />
              ))}
            </g>
          ))}

          {showEnds &&
            ends.map((s) => (
              <g key={s.key}>
                <line
                  x1={x(last) + 10}
                  x2={x(last) + 18}
                  y1={s.y}
                  y2={s.y}
                  stroke={s.colour}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                <text x={x(last) + 22} y={s.y} dy="0.32em" className="fill-dim text-[11px]">
                  {s.label}
                </text>
              </g>
            ))}
        </svg>

        {point && active !== null && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-10 min-w-40 rounded-md border border-line-bright bg-ink px-3 py-2"
            style={{
              ...(dataHigh ? { bottom: pad.bottom + 8 } : { top: pad.top }),
              ...(x(active) > width / 2
                ? { right: Math.max(width - x(active) + 12, 0) }
                : { left: x(active) + 12 }),
            }}
          >
            <div className="kicker !text-[0.5625rem]">
              {active === 0 ? "Unluckiest tenth" : active === last ? "Luckiest tenth" : `Tenth ${active + 1}`}
            </div>
            <ul className="mt-1.5 space-y-1">
              {SERIES.map((s) => (
                <li key={s.key} className="flex items-center gap-2 text-xs">
                  <span aria-hidden className="inline-block w-3 h-0.5 rounded-full" style={{ background: s.colour }} />
                  <span className="font-mono font-bold tabular-nums text-chalk">
                    {point[s.key as SeriesKey].toFixed(2)}
                  </span>
                  <span className="text-dim">{s.label}</span>
                </li>
              ))}
            </ul>
            <div className="mt-1.5 font-mono text-[0.625rem] text-faint">
              {point.n} players · gap {point.gap90 > 0 ? "+" : ""}
              {twoPlaces(point.gap90)}/90
            </div>
          </div>
        )}
      </div>

      <details className="mt-4 group">
        <summary className="cursor-pointer text-xs text-dim hover:text-chalk">Show as a table</summary>
        <div tabIndex={0} className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse font-mono text-xs tabular-nums">
            <thead>
              <tr>
                <th scope="col" className="text-left py-1.5 pr-3 border-b border-line whitespace-nowrap">
                  <span className="kicker">Tenth</span>
                </th>
                <th scope="col" className="text-right py-1.5 px-3 border-b border-line whitespace-nowrap">
                  <span className="kicker">Gap/90</span>
                </th>
                {SERIES.map((s) => (
                  <th key={s.key} scope="col" className="text-right py-1.5 px-3 border-b border-line whitespace-nowrap">
                    <span className="kicker">{s.label}</span>
                  </th>
                ))}
                <th scope="col" className="text-right py-1.5 px-3 border-b border-line whitespace-nowrap">
                  <span className="kicker">Players</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {deciles.map((d, i) => (
                <tr key={d.decile}>
                  <th scope="row" className="text-left py-1.5 border-b border-line font-normal text-dim">
                    {i + 1}
                  </th>
                  <td className="text-right py-1.5 px-3 border-b border-line text-dim">{twoPlaces(d.gap90)}</td>
                  {SERIES.map((s) => (
                    <td key={s.key} className="text-right py-1.5 px-3 border-b border-line">
                      {d[s.key as SeriesKey].toFixed(2)}
                    </td>
                  ))}
                  <td className="text-right py-1.5 pl-3 border-b border-line text-faint">{d.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
