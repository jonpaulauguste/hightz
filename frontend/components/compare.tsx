"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import type { Player } from "@/lib/types";

/**
 * Side-by-side player comparison.
 *
 * The hard part is that FPL's stats do not share a scale: 239 points, 25.5 xG
 * and £15.5m cannot go on one axis honestly. Two ways out — one chart per
 * metric, or put everything on a common scale. This uses the second: each bar
 * is the player's **percentile among regular starters**, and the raw value is
 * printed on the bar.
 *
 * That keeps a single axis (0-100) rather than resorting to a dual-axis chart,
 * and it answers the question people actually have — "is this good?" — which a
 * raw number cannot without knowing the distribution behind it.
 *
 * Percentiles are computed against players with 900+ minutes rather than all
 * 592, for the same reason the projection is: including the quarter of the
 * league that never plays would flatter everyone above them.
 */

/** Minutes required to count toward the reference distribution. Ten matches. */
const REGULAR_MINUTES = 900;

const MAX_SELECTED = 4;

/**
 * Categorical hues, assigned in fixed order and never cycled.
 * Validated against this site's chart surface for lightness, chroma, CVD
 * separation and contrast — all four checks pass.
 */
const SERIES = ["#3987e5", "#d95926", "#199e70", "#c98500"];

interface Metric {
  key: string;
  label: string;
  hint: string;
  value: (p: Player) => number;
  format: (v: number) => string;
  /** Higher is better for most stats, but not for price. */
  neutral?: boolean;
}

const METRICS: Metric[] = [
  {
    key: "proj",
    label: "Proj · next 5",
    hint: "Projected points over the next five gameweeks",
    value: (p) => (p.proj ?? []).reduce((a, b) => a + b, 0),
    format: (v) => v.toFixed(1),
  },
  {
    key: "total_points",
    label: "Points",
    hint: "Total points last season",
    value: (p) => p.total_points,
    format: (v) => String(Math.round(v)),
  },
  {
    key: "points_per_game",
    label: "Points per game",
    hint: "Average points in matches played",
    value: (p) => p.points_per_game,
    format: (v) => v.toFixed(1),
  },
  {
    key: "minutes",
    label: "Minutes",
    hint: "Total minutes played — the strongest single predictor of points",
    value: (p) => p.minutes,
    format: (v) => v.toLocaleString("en-GB"),
  },
  {
    key: "expected_goals",
    label: "xG",
    hint: "Expected goals — the quality of chances taken, which repeats better than goals",
    value: (p) => p.expected_goals,
    format: (v) => v.toFixed(1),
  },
  {
    key: "expected_assists",
    label: "xA",
    hint: "Expected assists — the quality of chances created",
    value: (p) => p.expected_assists,
    format: (v) => v.toFixed(1),
  },
  {
    key: "expected_goals_per_90",
    label: "xG per 90",
    hint: "Expected goals per 90 minutes — fairer than a raw total",
    value: (p) => p.expected_goals_per_90,
    format: (v) => v.toFixed(2),
  },
  {
    key: "defensive_contribution",
    label: "Defensive actions",
    hint: "Tackles, recoveries, blocks and interceptions — these score points now",
    value: (p) => p.defensive_contribution,
    format: (v) => String(Math.round(v)),
  },
  {
    key: "selected_by_percent",
    label: "Ownership",
    hint: "Percentage of managers who own this player",
    value: (p) => p.selected_by_percent,
    format: (v) => `${v.toFixed(1)}%`,
    neutral: true,
  },
  {
    key: "price",
    label: "Price",
    hint: "Current price — higher is not better, it is just dearer",
    value: (p) => p.price,
    format: (v) => `£${v.toFixed(1)}m`,
    neutral: true,
  },
];

/** Percentage of the reference group this value is greater than or equal to. */
function percentile(sorted: number[], value: number): number {
  if (sorted.length === 0) return 0;
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] <= value) low = mid + 1;
    else high = mid;
  }
  return (low / sorted.length) * 100;
}

export function Compare({ players }: { players: Player[] }) {
  const [selected, setSelected] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [showTable, setShowTable] = useState(false);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  // One sorted array per metric, built once — percentile lookups are then a
  // binary search rather than a scan over 592 players per bar.
  const distributions = useMemo(() => {
    const regulars = players.filter((p) => p.minutes >= REGULAR_MINUTES);
    const result = new Map<string, number[]>();
    for (const metric of METRICS) {
      result.set(
        metric.key,
        regulars.map(metric.value).sort((a, b) => a - b),
      );
    }
    return result;
  }, [players]);

  const chosen = selected.map((id) => byId.get(id)).filter((p): p is Player => p !== undefined);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return players
      .filter(
        (p) =>
          p.web_name.toLowerCase().includes(needle) ||
          p.full_name.toLowerCase().includes(needle),
      )
      .filter((p) => !selected.includes(p.id))
      .slice(0, 8);
  }, [players, query, selected]);

  function add(id: number) {
    if (selected.length >= MAX_SELECTED) return;
    setSelected([...selected, id]);
    setQuery("");
  }

  function remove(id: number) {
    setSelected(selected.filter((s) => s !== id));
  }

  return (
    <section>
      {/* Selection sits in one row above the chart. */}
      <div className="rule py-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="relative flex-1 min-w-[16rem] max-w-md">
            <label htmlFor="compare-search" className="kicker block">
              Add a player
            </label>
            <input
              id="compare-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                selected.length >= MAX_SELECTED ? "Four is the limit" : "Search by name"
              }
              disabled={selected.length >= MAX_SELECTED}
              className="mt-2 w-full bg-ink-raised border border-line-bright px-3 py-2 text-sm placeholder:text-faint focus:border-lime focus:outline-none disabled:opacity-40"
            />

            {matches.length > 0 && (
              <ul className="absolute z-20 mt-px w-full border border-line-bright bg-ink max-h-72 overflow-y-auto">
                {matches.map((player) => (
                  <li key={player.id}>
                    <button
                      type="button"
                      onClick={() => add(player.id)}
                      className="w-full flex items-center gap-3 px-3 py-2 border-b border-line text-left hover:bg-ink-raised transition-colors"
                    >
                      <PlayerPhoto playerCode={player.code} name={player.web_name} size={22} />
                      <span className="flex-1 min-w-0">
                        <span className="block font-display font-semibold text-sm truncate">
                          {player.web_name}
                        </span>
                        <span className="flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
                          <Badge teamCode={player.team_code} team={player.team} size={11} />
                          {player.team} · {player.position}
                        </span>
                      </span>
                      <span className="font-mono text-xs text-faint">
                        £{player.price.toFixed(1)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Legend. Always present for two or more series, so identity is
              never carried by colour alone. */}
          {chosen.length > 0 && (
            <div className="flex-1">
              <div className="kicker">Comparing</div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {chosen.map((player, i) => (
                  <li key={player.id}>
                    <button
                      type="button"
                      onClick={() => remove(player.id)}
                      title={`Remove ${player.web_name}`}
                      className="group flex items-center gap-2 border border-line-bright px-2.5 py-1.5 hover:border-flare transition-colors"
                    >
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0"
                        style={{ background: SERIES[i] }}
                      />
                      <span className="font-display font-semibold text-sm tracking-tight">
                        {player.web_name}
                      </span>
                      <span className="font-mono text-[0.625rem] text-faint">
                        {player.team}
                      </span>
                      <span className="font-mono text-xs text-faint group-hover:text-flare">
                        ×
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {chosen.length === 0 ? (
        <div className="mt-10 border border-line-bright p-6 sm:p-10 max-w-3xl">
          <div className="figure text-[clamp(1.75rem,5vw,3rem)] text-line-bright">
            PICK TWO
          </div>
          <p className="mt-6 text-dim leading-relaxed max-w-xl">
            Search above to add up to four players. Every bar is that player&apos;s
            percentile among regular starters, so you can see whether a number is
            actually good rather than just large.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-8 flex items-baseline justify-between gap-4">
            <p className="text-xs text-faint leading-relaxed max-w-2xl">
              Bars show percentile against players with {REGULAR_MINUTES}+ minutes last
              season. The number on each bar is the real value.
            </p>
            <button
              type="button"
              onClick={() => setShowTable((v) => !v)}
              className="link-rule font-mono text-xs text-dim shrink-0"
            >
              {showTable ? "Show chart" : "Show table"}
            </button>
          </div>

          {showTable ? (
            <ComparisonTable players={chosen} distributions={distributions} />
          ) : (
            <ComparisonChart players={chosen} distributions={distributions} />
          )}
        </>
      )}
    </section>
  );
}

function ComparisonChart({
  players,
  distributions,
}: {
  players: Player[];
  distributions: Map<string, number[]>;
}) {
  return (
    <div className="mt-6 space-y-5">
      {METRICS.map((metric) => {
        const sorted = distributions.get(metric.key) ?? [];

        return (
          <div key={metric.key} className="rule pt-3">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="font-display font-semibold text-sm tracking-tight" title={metric.hint}>
                {metric.label}
              </h3>
              {metric.neutral && (
                <span className="font-mono text-[0.625rem] text-faint">
                  higher is not better
                </span>
              )}
            </div>

            <div className="mt-2 space-y-1">
              {players.map((player, i) => {
                const raw = metric.value(player);
                const pct = percentile(sorted, raw);

                return (
                  <div key={player.id} className="flex items-center gap-3">
                    <span className="w-24 sm:w-28 shrink-0 font-mono text-[0.6875rem] text-dim truncate">
                      {player.web_name}
                    </span>

                    {/* The track is the 0-100 axis; the fill is the percentile.
                        A 2px gap keeps the fill off the track edge so adjacent
                        rows never appear to merge. */}
                    <div className="flex-1 h-5 bg-ink-raised relative">
                      <div
                        className="h-full rounded-r-[4px] transition-all"
                        style={{
                          width: `${Math.max(pct, 1.5)}%`,
                          background: SERIES[i],
                        }}
                        title={`${metric.label}: ${metric.format(raw)} — ${pct.toFixed(0)}th percentile`}
                      />
                      <span className="absolute inset-y-0 right-2 flex items-center font-mono text-[0.6875rem] tabular-nums text-chalk">
                        {metric.format(raw)}
                      </span>
                    </div>

                    <span className="w-10 shrink-0 text-right font-mono text-[0.625rem] tabular-nums text-faint">
                      {pct.toFixed(0)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <p className="text-xs text-faint leading-relaxed max-w-2xl pt-2">
        The right-hand column is the percentile. Season totals are from 2025/26 —
        pre-season the API still serves last season&apos;s numbers, so read these as
        form guides rather than this year&apos;s form.
      </p>
    </div>
  );
}

/** A table view, so the comparison is readable without relying on the chart. */
function ComparisonTable({
  players,
  distributions,
}: {
  players: Player[];
  distributions: Map<string, number[]>;
}) {
  return (
    <div className="mt-6 overflow-x-auto rule">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th scope="col" className="text-left px-3 py-3 border-b border-line w-full">
              <span className="kicker">Metric</span>
            </th>
            {players.map((player, i) => (
              <th
                key={player.id}
                scope="col"
                className="px-3 py-3 border-b border-line whitespace-nowrap text-right"
              >
                <span className="flex items-center justify-end gap-2">
                  <span aria-hidden className="size-2.5" style={{ background: SERIES[i] }} />
                  <span className="kicker">{player.web_name}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {METRICS.map((metric) => {
            const sorted = distributions.get(metric.key) ?? [];
            return (
              <tr key={metric.key} className="hover:bg-ink-raised transition-colors">
                <th scope="row" className="text-left px-3 py-2 border-b border-line">
                  <span className="font-display font-semibold text-sm tracking-tight">
                    {metric.label}
                  </span>
                </th>
                {players.map((player) => {
                  const raw = metric.value(player);
                  return (
                    <td
                      key={player.id}
                      className="px-3 py-2 border-b border-line text-right whitespace-nowrap"
                    >
                      <span className="font-mono text-sm tabular-nums">
                        {metric.format(raw)}
                      </span>
                      <span className="ml-2 font-mono text-[0.625rem] text-faint">
                        {percentile(sorted, raw).toFixed(0)}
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
  );
}
