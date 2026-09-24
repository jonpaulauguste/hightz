/**
 * The arithmetic behind a player's page, kept out of the page so it can be
 * tested. Everything here runs at build time, on the server: a player page
 * ships its own numbers, never the whole league's.
 */

import { buildPopulation, METRICS_BY_KEY, percentileRank, RADAR_AXES } from "./metrics";
import type { Eo, Player, PlayerGameweek, Team } from "./types";

export interface PriceSummary {
  first: number;
  last: number;
  change: number;
  low: number;
  high: number;
  firstDay: string;
}

/** Start, end, range and change of a daily series, skipping days with no sample. */
export function seriesSummary(values: Array<number | null>, days: string[]): PriceSummary | null {
  const known = values
    .map((value, i) => ({ value, day: days[i] }))
    .filter((point): point is { value: number; day: string } => point.value !== null);
  if (known.length === 0) return null;

  const numbers = known.map((p) => p.value);
  const first = known[0].value;
  const last = known[known.length - 1].value;
  return {
    first,
    last,
    change: Math.round((last - first) * 10) / 10,
    low: Math.min(...numbers),
    high: Math.max(...numbers),
    firstDay: known[0].day,
  };
}

export interface BandShare {
  label: string;
  eo: number | null;
  owned: number | null;
  captain: number | null;
}

/** A player's ownership in every rank band; null where he is under 1% EO there. */
export function bandShares(eo: Eo, id: number): BandShare[] {
  return eo.bands.map((band) => {
    const row = band.players.find((p) => p.id === id);
    return {
      label: band.label,
      eo: row?.eo ?? null,
      owned: row?.owned ?? null,
      captain: row?.captain ?? null,
    };
  });
}

export interface SeasonRow {
  round: number;
  opponent: string;
  isHome: boolean;
  minutes: number;
  points: number;
  goals: number;
  assists: number;
  xg: number;
  xa: number;
  bonus: number;
}

/** The player's matches this season, oldest first, with opponents' short names. */
export function seasonRows(rows: PlayerGameweek[], id: number, teams: Team[]): SeasonRow[] {
  const shortName = new Map(teams.map((t) => [t.id, t.short_name]));
  return rows
    .filter((row) => row.player_id === id)
    .sort((a, b) => a.round - b.round || a.kickoff_time.localeCompare(b.kickoff_time))
    .map((row) => ({
      round: row.round,
      opponent: shortName.get(row.opponent_team) ?? "?",
      isHome: row.was_home === 1,
      minutes: row.minutes,
      points: row.total_points,
      goals: row.goals_scored,
      assists: row.assists,
      xg: row.expected_goals,
      xa: row.expected_assists,
      bonus: row.bonus,
    }));
}

export interface PercentileRow {
  key: string;
  label: string;
  hint: string;
  value: string;
  pct: number;
}

/** The pop-up's percentile bars, computed here so the page ships no population. */
export function percentileRows(player: Player, players: Player[]): PercentileRow[] {
  const population = buildPopulation(players, player.position);
  return RADAR_AXES[player.position].flatMap((key) => {
    const metric = METRICS_BY_KEY.get(key);
    if (!metric) return [];
    const value = metric.get(player);
    return [
      {
        key,
        label: metric.label,
        hint: metric.hint,
        value: metric.format(value),
        pct: percentileRank(value, population.get(key) ?? [], metric.lowerIsBetter),
      },
    ];
  });
}
