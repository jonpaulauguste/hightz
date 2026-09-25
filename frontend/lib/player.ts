/**
 * The arithmetic behind a player's page, kept out of the page so it can be
 * tested. Everything here runs at build time, on the server: a player page
 * ships its own numbers, never the whole league's.
 */

import { buildPopulation, METRICS_BY_KEY, percentileRank, RADAR_AXES } from "./metrics";
import type { Eo, Player, PlayerGameweek, Position, Team } from "./types";

/** Defensive actions needed for the two-point bonus, by position. */
export const DEFCON_BAR: Record<Position, number | null> = { GKP: null, DEF: 10, MID: 12, FWD: 12 };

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
  cleanSheet: boolean;
  defcon: number;
  saves: number;
  xgc: number;
  cards: number;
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
      cleanSheet: row.clean_sheets > 0,
      defcon: row.defensive_contribution ?? 0,
      saves: row.saves ?? 0,
      xgc: row.expected_goals_conceded ?? 0,
      // A red counts as more than one yellow: it is the bigger cost.
      cards: (row.yellow_cards ?? 0) + 3 * (row.red_cards ?? 0),
    }));
}

export interface SeasonColumn {
  label: string;
  cell: (row: SeasonRow) => string;
  /** Mark a cell that earned something, such as a defensive bonus. */
  earned?: (row: SeasonRow) => boolean;
}

const dot = (n: number) => (n ? String(n) : "·");

/**
 * The season table's columns after GW, opponent, minutes and points.
 *
 * What a defender is picked for is clean sheets and the defensive bonus,
 * so his table leads with those; a keeper's with clean sheets and saves.
 * Attackers keep goals, assists and the chances behind them.
 */
export function seasonColumns(position: Position): SeasonColumn[] {
  const bar = DEFCON_BAR[position];
  const common: SeasonColumn[] = [
    { label: "Bonus", cell: (r) => dot(r.bonus) },
    { label: "Cards", cell: (r) => (r.cards ? (r.cards >= 3 ? "R" : "Y") : "·") },
  ];

  if (position === "GKP") {
    return [
      { label: "CS", cell: (r) => (r.cleanSheet ? "✓" : "·"), earned: (r) => r.cleanSheet },
      { label: "Saves", cell: (r) => dot(r.saves) },
      { label: "xGC", cell: (r) => r.xgc.toFixed(2) },
      ...common,
    ];
  }
  if (position === "DEF") {
    return [
      { label: "CS", cell: (r) => (r.cleanSheet ? "✓" : "·"), earned: (r) => r.cleanSheet },
      { label: "DC", cell: (r) => String(r.defcon), earned: (r) => bar !== null && r.defcon >= bar },
      { label: "G", cell: (r) => dot(r.goals) },
      { label: "A", cell: (r) => dot(r.assists) },
      { label: "xGI", cell: (r) => (r.xg + r.xa).toFixed(2) },
      ...common,
    ];
  }
  return [
    { label: "G", cell: (r) => dot(r.goals) },
    { label: "A", cell: (r) => dot(r.assists) },
    { label: "xG", cell: (r) => r.xg.toFixed(2) },
    { label: "xA", cell: (r) => r.xa.toFixed(2) },
    { label: "DC", cell: (r) => String(r.defcon), earned: (r) => bar !== null && r.defcon >= bar },
    common[0],
  ];
}

/** Matches at or over the defensive bar, out of matches played. */
export function defconRecord(rows: SeasonRow[], position: Position): { hits: number; played: number } | null {
  const bar = DEFCON_BAR[position];
  if (bar === null) return null;
  const played = rows.filter((r) => r.minutes > 0);
  return { hits: played.filter((r) => r.defcon >= bar).length, played: played.length };
}

/**
 * The headline numbers across the top of the page, by position.
 *
 * Every position shares points, points per game and minutes. After that, a
 * defender's line is the defensive bonus rate and record, clean sheets, xGI,
 * bonus and cards; a keeper's is saves and clean sheets against the goals his
 * defence was expected to concede; attackers keep goals, assists, xG and xA.
 */
export function headlineStats(player: Player, rows: SeasonRow[]): Array<{ label: string; value: string }> {
  const cards = rows.reduce((sum, r) => sum + r.cards, 0);
  const base = [
    { label: "Points", value: String(player.total_points) },
    { label: "Per game", value: player.points_per_game.toFixed(1) },
    { label: "Minutes", value: player.minutes.toLocaleString("en-GB") },
  ];
  const tail = [
    { label: "Bonus", value: String(player.bonus) },
    { label: "Cards", value: String(cards) },
  ];

  if (player.position === "DEF") {
    const record = defconRecord(rows, "DEF");
    return [
      ...base,
      { label: "Def. actions / 90", value: player.defensive_contribution_per_90.toFixed(1) },
      { label: "Defensive bonus", value: record ? `${record.hits} of ${record.played}` : "—" },
      { label: "Clean sheets", value: String(player.clean_sheets) },
      { label: "xGI", value: player.expected_goal_involvements.toFixed(2) },
      ...tail,
    ];
  }
  if (player.position === "GKP") {
    return [
      ...base,
      { label: "Saves", value: String(player.saves) },
      { label: "Clean sheets", value: String(player.clean_sheets) },
      { label: "xGC", value: player.expected_goals_conceded.toFixed(2) },
      ...tail,
    ];
  }
  return [
    ...base,
    { label: "Goals", value: String(player.goals_scored) },
    { label: "Assists", value: String(player.assists) },
    { label: "xG", value: player.expected_goals.toFixed(2) },
    { label: "xA", value: player.expected_assists.toFixed(2) },
    tail[0],
  ];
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
