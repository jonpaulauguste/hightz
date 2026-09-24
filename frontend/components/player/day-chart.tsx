"use client";

import { type PointerEvent, useState } from "react";

import { dayMonth } from "@/lib/format";

const FORMATS = {
  price: (v: number) => `£${v.toFixed(1)}m`,
  percent: (v: number) => `${v.toFixed(1)}%`,
};

/** SVG coordinates to two places: plenty for a 100-unit box, a third of the bytes. */
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * One daily series as a line: price, or ownership.
 *
 * A single series, so no legend — the heading above names it. The line is an
 * SVG stretched to its box with a non-scaling stroke, so it stays 2px at any
 * width; labels, the hover dot and the readout are ordinary HTML over it, so
 * nothing is distorted. A day with no sample breaks the line rather than
 * being bridged.
 *
 * A client component for the hover layer: the server sends the numbers once
 * (a few KB even by May, when there are ~270 days) and the crosshair is drawn
 * here, instead of the markup carrying a hover target for every day.
 */
export function DayChart({
  values,
  days,
  kind,
  colour,
  label,
}: {
  values: Array<number | null>;
  days: string[];
  kind: keyof typeof FORMATS;
  colour: string;
  label: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const format = FORMATS[kind];

  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) {
    return <p className="text-sm text-faint">Not enough days sampled yet.</p>;
  }

  const low = Math.min(...known);
  const high = Math.max(...known);
  const pad = high === low ? Math.max(Math.abs(high) * 0.05, 0.1) : (high - low) * 0.15;
  const lo = low - pad;
  const hi = high + pad;
  const last = values.length - 1;
  const x = (i: number) => round2((i / last) * 100);
  const y = (v: number) => round2(40 - ((v - lo) / (hi - lo)) * 40);

  // Runs of consecutive sampled days, each drawn as its own line.
  const runs: string[] = [];
  let current: string[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (current.length > 1) runs.push(current.join(" "));
      current = [];
    } else {
      current.push(`${x(i)},${y(v)}`);
    }
  });
  if (current.length > 1) runs.push(current.join(" "));

  const latest = values.findLast((v): v is number => v !== null) as number;

  function track(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const i = Math.round(((event.clientX - box.left) / box.width) * last);
    setActive(Math.min(Math.max(i, 0), last));
  }

  const value = active === null ? null : values[active];
  const left = active === null ? 0 : x(active);

  return (
    <figure>
      <div className="grid grid-cols-[3.25rem_1fr_3.5rem] items-stretch gap-2">
        <div className="flex flex-col justify-between py-0.5 text-right font-mono text-[0.625rem] tabular-nums text-faint">
          <span>{format(high)}</span>
          <span>{format(low)}</span>
        </div>
        <div
          className="relative h-24 touch-pan-y border-b border-l border-line"
          onPointerMove={track}
          onPointerDown={track}
          onPointerLeave={() => setActive(null)}
        >
          <svg
            viewBox="0 0 100 40"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            role="img"
            aria-label={`${label}: from ${format(known[0])} to ${format(latest)}, between ${format(low)} and ${format(high)}`}
          >
            {active !== null && (
              <line
                x1={left}
                x2={left}
                y1={0}
                y2={40}
                stroke="var(--color-line-bright)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {runs.map((points) => (
              <polyline
                key={points}
                points={points}
                fill="none"
                stroke={colour}
                strokeWidth={2}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {active !== null && (
            <>
              {value !== null && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-ink"
                  style={{ left: `${left}%`, top: `${(y(value) / 40) * 100}%`, background: colour }}
                />
              )}
              <span
                className={`pointer-events-none absolute -top-6 whitespace-nowrap rounded-sm border border-line bg-ink-raised px-1.5 py-0.5 font-mono text-[0.625rem] tabular-nums ${
                  left < 15 ? "" : left > 85 ? "-translate-x-full" : "-translate-x-1/2"
                }`}
                style={{ left: `${left}%` }}
              >
                <span className="text-faint">{dayMonth(`${days[active]}T12:00:00Z`)}</span>{" "}
                <span className="font-bold text-chalk">{value === null ? "not sampled" : format(value)}</span>
              </span>
            </>
          )}
        </div>
        <div className="flex items-center font-mono text-xs font-bold tabular-nums text-chalk">{format(latest)}</div>
      </div>
      <figcaption className="mt-1 ml-[3.75rem] mr-[4rem] flex justify-between font-mono text-[0.625rem] text-faint">
        <span>{dayMonth(`${days[0]}T12:00:00Z`)}</span>
        <span>{dayMonth(`${days[last]}T12:00:00Z`)}</span>
      </figcaption>
    </figure>
  );
}
