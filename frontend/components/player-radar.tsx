"use client";

import { comparisonColours } from "@/lib/club-colours";
import { PlayerLink } from "@/components/player-link";
import { evidenceMinutes } from "@/lib/blend";
import {
  MIN_MINUTES_FOR_RANKING,
  METRICS_BY_KEY,
  RADAR_AXES,
  buildPopulation,
  percentileRank,
} from "@/lib/metrics";
import type { Player, Position } from "@/lib/types";

/**
 * Radar comparison for two or three players of the same position.
 *
 * Each axis is a **percentile against positional peers**, not a raw value.
 * That is the only honest way to put xG per 90 (tops out near 1) on the same
 * chart as threat per 90 (tops out near 100) — without it the shape would be
 * dictated by the units rather than the player. A point at the outer edge
 * means "best among defenders with real minutes", not "scored 100".
 *
 * Colours come from each player's club, so Saka is Arsenal red and Palmer is
 * Chelsea blue and the chart needs almost no legend. Where two clubs' colours
 * are too close to separate, the second falls back to its club's accent.
 *
 * Drawn as inline SVG rather than with a chart library: it is a dozen polygon
 * points, and the alternative is shipping a charting runtime to draw them.
 */

/* The drawing box is wider than it is tall because the axis labels sit
   outside the shape and the left and right ones are the longest. A square
   viewBox clipped them to "ions / 90". */
const WIDTH = 420;
const HEIGHT = 340;
const CX = WIDTH / 2;
const CY = HEIGHT / 2;
const RADIUS = 112;
const LABEL_RADIUS = 1.24;
const RINGS = 4;

/** Stroke patterns per series, so shapes stay distinguishable without colour. */
const DASHES = ["none", "6 3", "2 3"];

/** Vertex position for axis `i` of `n`, at `fraction` of full radius. */
function point(i: number, n: number, fraction: number): [number, number] {
  // Start at twelve o'clock and go clockwise, which is how these are read.
  const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
  return [CX + Math.cos(angle) * RADIUS * fraction, CY + Math.sin(angle) * RADIUS * fraction];
}

const toPath = (points: Array<[number, number]>) =>
  points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ") +
  " Z";

export function PlayerRadar({
  players,
  allPlayers,
  position,
}: {
  players: Player[];
  allPlayers: Player[];
  position: Position;
}) {
  const axes = RADAR_AXES[position];
  const population = buildPopulation(allPlayers, position);

  /*
   * Club colours, pulled apart where they collide. Man United and Forest are
   * both red; drawing both in their own primary produced two identical shapes
   * and no way to tell which was which. comparisonColours falls back to the
   * club's accent for the second of any two colours that are too close.
   */
  const colours = comparisonColours(players.map((p) => p.team));

  const series = players.map((player, playerIndex) => {
    const primary = colours[playerIndex];
    const values = axes.map((key) => {
      const metric = METRICS_BY_KEY.get(key);
      if (!metric) return { key, fraction: 0, raw: 0, label: key };

      const raw = metric.get(player);
      const fraction = percentileRank(
        raw,
        population.get(key) ?? [],
        metric.lowerIsBetter,
      );
      return { key, fraction, raw, label: metric.label };
    });

    return { player, colour: primary, values };
  });

  // Flag players whose rates are being ranked off too few minutes to trust.
  const thin = players.filter((p) => evidenceMinutes(p) < MIN_MINUTES_FOR_RANKING);

  return (
    <div>
      <div className="flex flex-col items-center gap-8">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="w-full max-w-[34rem]"
          role="img"
          aria-label={`Radar comparing ${players.map((p) => p.web_name).join(" and ")}`}
        >
          {/* Rings. Hairlines, like every other structure on the site. */}
          {Array.from({ length: RINGS }, (_, ring) => (
            <path
              key={ring}
              d={toPath(axes.map((_, i) => point(i, axes.length, (ring + 1) / RINGS)))}
              fill="none"
              stroke="var(--color-line-bright)"
              strokeWidth={0.75}
            />
          ))}

          {/* Spokes */}
          {axes.map((key, i) => {
            const [x, y] = point(i, axes.length, 1);
            return (
              <line
                key={key}
                x1={CX}
                y1={CY}
                x2={x}
                y2={y}
                stroke="var(--color-line-bright)"
                strokeWidth={0.75}
              />
            );
          })}

          {series.map(({ player, colour, values }, seriesIndex) => {
            const shape = values.map((v, i) => point(i, axes.length, Math.max(v.fraction, 0.02)));
            return (
              <g key={player.id}>
                <path
                  d={toPath(shape)}
                  fill={colour}
                  fillOpacity={series.length > 1 ? 0.18 : 0.3}
                  stroke={colour}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  /* A second cue that does not depend on colour at all, so the
                     chart still reads for a colour-blind viewer and when two
                     clubs genuinely share a shade. */
                  strokeDasharray={DASHES[seriesIndex % DASHES.length]}
                />
                {shape.map(([x, y], i) => (
                  <circle key={i} cx={x} cy={y} r={3.5} fill={colour} />
                ))}
              </g>
            );
          })}

          {/* Axis labels, nudged outward and aligned so they never overlap the
              shape at the left and right extremes. */}
          {axes.map((key, i) => {
            const [x, y] = point(i, axes.length, LABEL_RADIUS);
            const metric = METRICS_BY_KEY.get(key);
            const anchor = x < CX - 6 ? "end" : x > CX + 6 ? "start" : "middle";
            return (
              <text
                key={key}
                x={x}
                y={y}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="font-mono"
                fontSize={10}
                fill="var(--color-dim)"
              >
                {metric?.short ?? metric?.label ?? key}
              </text>
            );
          })}
        </svg>

        {/* Read-out. The radar shows shape; the table gives the actual numbers,
            because a percentile alone never answers "how many goals". */}
        <div className="w-full min-w-0 max-w-3xl">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="text-left py-2 border-b border-line">
                  <span className="kicker">Metric</span>
                </th>
                {series.map(({ player, colour }, seriesIndex) => (
                  <th key={player.id} className="text-right py-2 border-b border-line">
                    <span className="inline-flex items-center gap-1.5">
                      <svg aria-hidden width="14" height="8" className="shrink-0">
                        <line
                          x1="0" y1="4" x2="14" y2="4"
                          stroke={colour}
                          strokeWidth={2.5}
                          strokeDasharray={DASHES[seriesIndex % DASHES.length]}
                        />
                      </svg>
                      <PlayerLink id={player.id} className="font-display font-semibold text-sm tracking-tight">
                        {player.web_name}
                      </PlayerLink>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {axes.map((key, axisIndex) => {
                const metric = METRICS_BY_KEY.get(key);
                const best = Math.max(...series.map((s) => s.values[axisIndex].fraction));

                return (
                  <tr key={key} className="hover:bg-ink-raised transition-colors">
                    <th scope="row" className="text-left py-2 border-b border-line font-normal">
                      <span className="text-sm text-dim" title={metric?.hint}>
                        {metric?.label ?? key}
                      </span>
                    </th>
                    {series.map(({ player, values }) => {
                      const value = values[axisIndex];
                      const leads = series.length > 1 && value.fraction === best;
                      return (
                        <td
                          key={player.id}
                          className="text-right py-2 border-b border-line font-mono text-sm tabular-nums"
                        >
                          <span className={leads ? "text-chalk font-bold" : "text-dim"}>
                            {metric?.format(value.raw) ?? value.raw.toFixed(1)}
                          </span>
                          <span className="ml-2 text-[0.625rem] text-faint">
                            {Math.round(value.fraction * 100)}
                            <span className="opacity-60">%</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="mt-5 text-xs text-faint leading-relaxed max-w-3xl">
        Each axis is a percentile against {position} players with at least{" "}
        {MIN_MINUTES_FOR_RANKING} minutes — the outer edge is the best in the league for that
        position, not a fixed number. The figures in the table are the real values.
        {thin.length > 0 && (
          <>
            {" "}
            <span className="text-flare">
              {thin.map((p) => p.web_name).join(" and ")}{" "}
              {thin.length === 1 ? "has" : "have"} under {MIN_MINUTES_FOR_RANKING} minutes, so
              per-90 rates are drawn from a small sample and will move a lot.
            </span>
          </>
        )}
      </p>
    </div>
  );
}
