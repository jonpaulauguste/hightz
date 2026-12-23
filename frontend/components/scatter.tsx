"use client";

import { useMemo, useState } from "react";

import { clubColours } from "@/lib/club-colours";
import { METRICS, METRICS_BY_KEY, MIN_MINUTES_FOR_RANKING, metricsFor } from "@/lib/metrics";
import { evidenceMinutes, hasLeft } from "@/lib/blend";
import type { Player, Position } from "@/lib/types";
import { type Packed, unpack } from "@/lib/packed";

/**
 * Two metrics against each other, every qualifying player a dot.
 *
 * The point is to find the top-right corner: players good at two things at
 * once. A table sorted by one column can never show that, because it hides the
 * trade-off — the leader in xG per 90 might be bottom of the league for
 * minutes, and a scatter makes that obvious at a glance.
 *
 * Dots are coloured by club, so a cluster of one colour in a corner reads as
 * "this team creates a lot" without a legend.
 */

const WIDTH = 720;
const HEIGHT = 460;
const PAD = { top: 24, right: 24, bottom: 52, left: 64 };

const POSITIONS: Array<Position | "ALL"> = ["ALL", "GKP", "DEF", "MID", "FWD"];

export function Scatter({ players: packed }: { players: Packed<Player> }) {
  const players = useMemo(() => unpack(packed), [packed]);
  const [xKey, setXKey] = useState("expected_goals_per_90");
  const [yKey, setYKey] = useState("expected_assists_per_90");
  const [position, setPosition] = useState<Position | "ALL">("MID");
  const [minMinutes, setMinMinutes] = useState(MIN_MINUTES_FOR_RANKING);
  const [hovered, setHovered] = useState<number | null>(null);

  const available = position === "ALL" ? METRICS : metricsFor(position);
  const xMetric = METRICS_BY_KEY.get(xKey) ?? METRICS[0];
  const yMetric = METRICS_BY_KEY.get(yKey) ?? METRICS[1];

  const points = useMemo(() => {
    return players
      .filter((p) => position === "ALL" || p.position === position)
      // Both seasons count toward the sample. Filtering on this season
      // alone emptied the plot completely in August, when nobody has any.
      .filter((p) => !hasLeft(p) && evidenceMinutes(p) >= minMinutes)
      .map((player) => ({
        player,
        x: xMetric.get(player),
        y: yMetric.get(player),
        colour: clubColours(player.team).primary,
      }));
  }, [players, position, minMinutes, xMetric, yMetric]);

  const bounds = useMemo(() => {
    if (points.length === 0) return { minX: 0, maxX: 1, minY: 0, maxY: 1 };
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    // Always anchor at zero where the data is non-negative: a scatter of rates
    // that starts at 0.4 exaggerates small differences into big ones.
    const minX = Math.min(0, ...xs);
    const minY = Math.min(0, ...ys);
    const maxX = Math.max(...xs) || 1;
    const maxY = Math.max(...ys) || 1;
    return { minX, maxX: maxX + (maxX - minX) * 0.06, minY, maxY: maxY + (maxY - minY) * 0.06 };
  }, [points]);

  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const toX = (v: number) =>
    PAD.left + ((v - bounds.minX) / (bounds.maxX - bounds.minX || 1)) * plotW;
  const toY = (v: number) =>
    PAD.top + plotH - ((v - bounds.minY) / (bounds.maxY - bounds.minY || 1)) * plotH;

  // Median lines split the chart into quadrants; the top-right is the one that
  // matters, and without them "good at both" is a judgement rather than a read.
  const medians = useMemo(() => {
    if (points.length === 0) return { x: 0, y: 0 };
    const mid = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)];
    };
    return { x: mid(points.map((p) => p.x)), y: mid(points.map((p) => p.y)) };
  }, [points]);

  // Label only the standouts — everything labelled is unreadable at 400 dots.
  const labelled = useMemo(() => {
    const scored = points.map((p) => ({
      ...p,
      score:
        (p.x - bounds.minX) / (bounds.maxX - bounds.minX || 1) +
        (p.y - bounds.minY) / (bounds.maxY - bounds.minY || 1),
    }));
    return new Set(
      scored
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map((p) => p.player.id),
    );
  }, [points, bounds]);

  const active = hovered !== null ? points.find((p) => p.player.id === hovered) : null;

  return (
    <section>
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-4 py-4">
        <Picker label="X axis" value={xKey} onChange={setXKey} options={available} />
        <Picker label="Y axis" value={yKey} onChange={setYKey} options={available} />

        <div className="flex items-center gap-3">
          <span className="kicker">Position</span>
          <div className="flex">
            {POSITIONS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPosition(p)}
                aria-pressed={position === p}
                className={`font-mono text-xs px-2 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors ${
                  position === p
                    ? "bg-lime text-ink border-lime"
                    : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {p === "ALL" ? "All" : p}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-3">
          <span className="kicker">Min minutes</span>
          <input
            type="range"
            min={0}
            max={2500}
            step={90}
            value={minMinutes}
            onChange={(e) => setMinMinutes(Number(e.target.value))}
            className="w-28 accent-lime"
          />
          <span className="font-mono text-xs tabular-nums text-dim w-10">{minMinutes}</span>
        </label>

        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          {points.length} players
        </span>
      </div>

      <div tabIndex={0} className="mt-4 overflow-x-auto">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="w-full min-w-[40rem]"
          role="img"
          aria-label={`${yMetric.label} against ${xMetric.label}`}
        >
          {/* Quadrant lines */}
          <line
            x1={toX(medians.x)} y1={PAD.top} x2={toX(medians.x)} y2={PAD.top + plotH}
            stroke="var(--color-line-bright)" strokeDasharray="3 3" strokeWidth={1}
          />
          <line
            x1={PAD.left} y1={toY(medians.y)} x2={PAD.left + plotW} y2={toY(medians.y)}
            stroke="var(--color-line-bright)" strokeDasharray="3 3" strokeWidth={1}
          />

          {/* Axes */}
          <line
            x1={PAD.left} y1={PAD.top + plotH} x2={PAD.left + plotW} y2={PAD.top + plotH}
            stroke="var(--color-line-bright)" strokeWidth={1}
          />
          <line
            x1={PAD.left} y1={PAD.top} x2={PAD.left} y2={PAD.top + plotH}
            stroke="var(--color-line-bright)" strokeWidth={1}
          />

          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const xv = bounds.minX + (bounds.maxX - bounds.minX) * t;
            const yv = bounds.minY + (bounds.maxY - bounds.minY) * t;
            return (
              <g key={t}>
                <text
                  x={toX(xv)} y={PAD.top + plotH + 16} textAnchor="middle"
                  className="font-mono" fontSize={11} fill="var(--color-faint)"
                >
                  {xMetric.format(xv)}
                </text>
                <text
                  x={PAD.left - 8} y={toY(yv)} textAnchor="end" dominantBaseline="middle"
                  className="font-mono" fontSize={11} fill="var(--color-faint)"
                >
                  {yMetric.format(yv)}
                </text>
              </g>
            );
          })}

          <text
            x={PAD.left + plotW / 2} y={HEIGHT - 8} textAnchor="middle"
            className="font-mono" fontSize={12} fill="var(--color-dim)"
          >
            {xMetric.label.toUpperCase()}
          </text>
          <text
            x={14} y={PAD.top + plotH / 2} textAnchor="middle"
            transform={`rotate(-90 14 ${PAD.top + plotH / 2})`}
            className="font-mono" fontSize={12} fill="var(--color-dim)"
          >
            {yMetric.label.toUpperCase()}
          </text>

          {points.map(({ player, x, y, colour }) => {
            const isActive = hovered === player.id;
            return (
              <circle
                key={player.id}
                cx={toX(x)}
                cy={toY(y)}
                r={isActive ? 6 : 4}
                fill={colour}
                fillOpacity={hovered === null || isActive ? 0.85 : 0.25}
                stroke={isActive ? "var(--color-chalk)" : "none"}
                strokeWidth={1.5}
                onMouseEnter={() => setHovered(player.id)}
                onMouseLeave={() => setHovered(null)}
                className="cursor-pointer transition-all"
              >
                {/* One interpolated string, not a mix of text and expressions:
                    multiple JSX text children in an SVG <title> serialise
                    differently on the server and the client, which trips a
                    hydration mismatch. */}
                <title>
                  {`${player.web_name} (${player.team}) — ${xMetric.label} ${xMetric.format(
                    x,
                  )}, ${yMetric.label} ${yMetric.format(y)}`}
                </title>
              </circle>
            );
          })}

          {points
            .filter((p) => labelled.has(p.player.id) && hovered === null)
            .map(({ player, x, y }) => (
              <text
                key={player.id}
                // Near the right edge the name goes on the dot's left, or it is cut off.
                x={toX(x) + (toX(x) > WIDTH * 0.85 ? -8 : 8)}
                textAnchor={toX(x) > WIDTH * 0.85 ? "end" : "start"}
                y={toY(y) - 6}
                className="font-display"
                fontSize={12}
                fontWeight={600}
                fill="var(--color-chalk)"
              >
                {player.web_name}
              </text>
            ))}
        </svg>
      </div>

      <div className="mt-3 min-h-[2.5rem]">
        {active ? (
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <span className="font-display font-bold tracking-tight">
              {active.player.web_name}
            </span>
            <span className="font-mono text-xs text-faint">
              {active.player.team} · {active.player.position} · £
              {active.player.price.toFixed(1)}m · {active.player.minutes} mins
            </span>
            <span className="font-mono text-xs text-dim">
              {xMetric.label} <span className="text-chalk">{xMetric.format(active.x)}</span>
            </span>
            <span className="font-mono text-xs text-dim">
              {yMetric.label} <span className="text-chalk">{yMetric.format(active.y)}</span>
            </span>
          </div>
        ) : (
          <p className="text-xs text-faint leading-relaxed max-w-3xl">
            Dashed lines are medians. Top right beats the median at both.
          </p>
        )}
      </div>
    </section>
  );
}

function Picker({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: typeof METRICS;
}) {
  return (
    <label className="flex items-center gap-3">
      <span className="kicker">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="select-flat bg-ink-raised border border-line-bright px-2 py-1.5 text-sm focus:border-lime focus:outline-none"
      >
        {options.map((metric) => (
          <option key={metric.key} value={metric.key} title={metric.hint}>
            {metric.label}
          </option>
        ))}
      </select>
    </label>
  );
}
