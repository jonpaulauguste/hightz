"use client";

import Link from "next/link";

import { Badge, PlayerPhoto } from "@/components/crest";
import { FixtureStrip } from "@/components/fixture-strip";
import { clubColours } from "@/lib/club-colours";
import { evidenceMinutes } from "@/lib/blend";
import {
  MIN_MINUTES_FOR_RANKING,
  METRICS_BY_KEY,
  RADAR_AXES,
  buildPopulation,
  percentileRank,
} from "@/lib/metrics";
import type { Player, TickerCell } from "@/lib/types";

/**
 * The expanded row under a player in the table.
 *
 * Two things a sorted table cannot tell you, side by side: how this player
 * ranks against others in their position, and what their next five fixtures
 * look like. A number like "0.31 xG/90" means nothing on its own — the bar
 * showing it is the 90th percentile for a midfielder is the actual insight.
 */
export function PlayerDetail({
  player,
  allPlayers,
  fixtures,
}: {
  player: Player;
  allPlayers: Player[];
  fixtures?: TickerCell[][];
}) {
  const population = buildPopulation(allPlayers, player.position);
  const axes = RADAR_AXES[player.position];
  const { primary } = clubColours(player.team);

  const thin = evidenceMinutes(player) < MIN_MINUTES_FOR_RANKING;

  const raw: Array<[string, string]> = [
    ["Minutes", player.minutes.toLocaleString("en-GB")],
    ["Starts", String(player.starts)],
    ["Goals", String(player.goals_scored)],
    ["Assists", String(player.assists)],
    ["xG", player.expected_goals.toFixed(2)],
    ["xA", player.expected_assists.toFixed(2)],
    ["xGI", player.expected_goal_involvements.toFixed(2)],
    ["Clean sheets", String(player.clean_sheets)],
    ["Bonus", String(player.bonus)],
    ["BPS", String(player.bps)],
  ];

  const defensive: Array<[string, string]> = [
    ["Def. actions", String(player.defensive_contribution)],
    ["Tackles", String(player.tackles)],
    ["Recoveries", String(player.recoveries)],
    ["Blocks / clearances / int.", String(player.clearances_blocks_interceptions)],
  ];

  return (
    <div className="bg-ink-sunk border-t border-line px-3 sm:px-6 py-6">
      <div className="grid lg:grid-cols-[minmax(0,18rem)_1fr_minmax(0,16rem)] gap-8">
        {/* Identity */}
        <div>
          <div className="flex items-start gap-3">
            <PlayerPhoto playerCode={player.code} name={player.web_name} size={56} />
            <div className="min-w-0">
              <div className="font-display text-lg font-bold tracking-tight leading-tight">
                {player.full_name}
              </div>
              <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-faint">
                <Badge teamCode={player.team_code} team={player.team} size={13} />
                {player.team} · {player.position} · £{player.price.toFixed(1)}m
              </div>
              <div className="mt-1 font-mono text-xs text-faint">
                {player.selected_by_percent.toFixed(1)}% owned · {player.total_points} pts
              </div>
            </div>
          </div>

          {player.news && (
            <p className="mt-4 border-l-2 border-flare pl-3 text-xs text-dim leading-relaxed">
              {player.news}
              {player.chance_of_playing_next_round !== null && (
                <span className="block mt-1 text-faint">
                  {player.chance_of_playing_next_round}% chance of playing
                </span>
              )}
            </p>
          )}

          {fixtures && fixtures.length > 0 && (
            <div className="mt-5">
              <div className="kicker mb-2">Next {fixtures.length}</div>
              <FixtureStrip cells={fixtures} />
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
            <Link href={`/players/${player.id}`} className="link-rule text-xs text-chalk">
              Full profile <span aria-hidden>→</span>
            </Link>
            <Link href={`/compare?position=${player.position}`} className="link-rule text-xs text-dim">
              Compare with someone <span aria-hidden>→</span>
            </Link>
          </div>
        </div>

        {/* Percentile bars — the part a table cannot show. */}
        <div>
          <div className="kicker mb-3">
            Against other {player.position}s
            {thin && <span className="text-flare"> · small sample</span>}
          </div>
          <ul className="space-y-2.5">
            {axes.map((key) => {
              const metric = METRICS_BY_KEY.get(key);
              if (!metric) return null;

              const value = metric.get(player);
              const pct = percentileRank(
                value,
                population.get(key) ?? [],
                metric.lowerIsBetter,
              );

              return (
                <li key={key} className="grid grid-cols-[9rem_1fr_4rem] items-center gap-3">
                  <span className="text-xs text-dim truncate" title={metric.hint}>
                    {metric.label}
                  </span>
                  <span className="h-3 bg-ink border border-line relative">
                    <span
                      className="absolute inset-y-0 left-0"
                      style={{ width: `${Math.max(pct * 100, 1.5)}%`, backgroundColor: primary }}
                    />
                  </span>
                  <span className="font-mono text-xs tabular-nums text-right">
                    {metric.format(value)}
                    <span className="ml-1.5 text-[0.625rem] text-faint">
                      {Math.round(pct * 100)}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[0.6875rem] text-faint leading-relaxed">
            Bars are percentiles against {player.position}s with {MIN_MINUTES_FOR_RANKING}+
            minutes. The number on the right is the real value; the small grey one is the
            percentile.
          </p>
        </div>

        {/* Raw totals */}
        <div>
          <div className="kicker mb-3">Season totals</div>
          <dl className="space-y-1">
            {raw.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3">
                <dt className="text-xs text-dim">{label}</dt>
                <dd className="font-mono text-xs tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          {(player.position === "DEF" || player.position === "MID") && (
            <>
              <div className="kicker mt-5 mb-3">Defensive work</div>
              <dl className="space-y-1">
                {defensive.map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3">
                    <dt className="text-xs text-dim">{label}</dt>
                    <dd className="font-mono text-xs tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
