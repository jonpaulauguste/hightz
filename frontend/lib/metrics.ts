/**
 * Player metrics, and how to compare them fairly.
 *
 * Everything here comes from the official FPL API. Worth being explicit about
 * what that means, because it is a real limitation: FPL publishes expected
 * goals and assists, its own ICT components, and the defensive-contribution
 * family. It does **not** publish shots, touches in the box, big chances, or
 * anything positional. Those live with Opta and its licensees, so a metric not
 * listed below is missing because the data is not available, not because it
 * was overlooked.
 *
 * `threat` and `creativity` are the closest available proxies: FPL builds
 * threat from shot volume and location, and creativity from chance creation.
 * They are indices rather than counts, so they are useful for ranking players
 * against each other and meaningless as absolute quantities.
 */

import { blendedRate, evidenceMinutes, hasLeft } from "./blend";
import type { Player, Position } from "./types";

export interface Metric {
  key: string;
  label: string;
  /** Longer explanation, shown on hover and in the axis legend. */
  hint: string;
  /** Abbreviated label for a radar axis, where there is no room for the full one. */
  short?: string;
  /** Pull the raw value off a player. */
  get: (player: Player) => number;
  /** How to render the raw value. */
  format: (value: number) => string;
  /** True when a lower number is better, so percentiles can be inverted. */
  lowerIsBetter?: boolean;
  /** Positions this metric is meaningful for. Absent means all. */
  positions?: Position[];
}

/**
 * A per-90 rate that weighs this season against last.
 *
 * Used instead of a plain per-90 for every rate below. In August the current
 * season is a handful of minutes and the honest estimate is mostly last
 * year's; by the spring it is almost entirely this year's. See lib/blend.ts
 * for why the alternative — picking one season — breaks a page every August.
 */
const rate = (player: Player, current: number, last: number) =>
  blendedRate(current, player.minutes ?? 0, last, player.last_minutes ?? 0, player.last_weight ?? 1);

const one = (v: number) => v.toFixed(1);
const two = (v: number) => v.toFixed(2);
const int = (v: number) => Math.round(v).toLocaleString("en-GB");

export const METRICS: Metric[] = [
  {
    key: "total_points",
    label: "Points",
    hint: "Total FPL points",
    get: (p) => p.total_points,
    format: int,
  },
  {
    key: "points_per_game",
    label: "Points / 90",
    short: "Pts/90",
    hint: "FPL points per ninety minutes, weighing this season against last",
    get: (p) => rate(p, p.total_points ?? 0, p.last_total_points ?? 0),
    format: one,
  },
  {
    key: "minutes",
    label: "Minutes",
    // Minutes actually played this season. The blended "evidence" figure
    // (lib/blend.ts) only decides who has enough data to be charted; shown
    // as "Minutes" it credited players with last season's appearances.
    hint: "Minutes played this season",
    get: (p) => p.minutes ?? 0,
    format: int,
  },
  {
    key: "starts",
    label: "Starts",
    hint: "Matches started, rather than come on in",
    get: (p) => p.starts,
    format: int,
  },
  {
    key: "goals_per_90",
    label: "Goals / 90",
    hint: "Goals per ninety minutes",
    get: (p) => rate(p, p.goals_scored ?? 0, p.last_goals_scored ?? 0),
    format: two,
  },
  {
    key: "assists_per_90",
    label: "Assists / 90",
    hint: "Assists per ninety minutes",
    get: (p) => rate(p, p.assists ?? 0, p.last_assists ?? 0),
    format: two,
  },
  {
    key: "expected_goals_per_90",
    label: "xG / 90",
    short: "xG/90",
    hint: "Expected goals per ninety — the quality of chances taken, not whether they went in",
    get: (p) => rate(p, p.expected_goals ?? 0, p.last_expected_goals ?? 0),
    format: two,
  },
  {
    key: "expected_assists_per_90",
    label: "xA / 90",
    short: "xA/90",
    hint: "Expected assists per ninety — the quality of chances created",
    get: (p) => rate(p, p.expected_assists ?? 0, p.last_expected_assists ?? 0),
    format: two,
  },
  {
    key: "expected_goal_involvements_per_90",
    label: "xGI / 90",
    short: "xGI/90",
    hint: "Expected goals plus assists per ninety",
    get: (p) =>
      rate(p, p.expected_goals ?? 0, p.last_expected_goals ?? 0) +
      rate(p, p.expected_assists ?? 0, p.last_expected_assists ?? 0),
    format: two,
  },
  {
    key: "threat_per_90",
    label: "Threat / 90",
    short: "Threat/90",
    hint: "Shooting index per ninety, built from shot volume and location. The closest stand-in for shots taken",
    get: (p) => rate(p, p.threat ?? 0, p.last_threat ?? 0),
    format: one,
  },
  {
    key: "creativity_per_90",
    label: "Creativity / 90",
    short: "Creat/90",
    hint: "Chance-creation index per ninety. The closest stand-in for big chances created",
    get: (p) => rate(p, p.creativity ?? 0, p.last_creativity ?? 0),
    format: one,
  },
  {
    key: "influence_per_90",
    label: "Influence / 90",
    hint: "FPL's index for match-affecting actions per ninety",
    get: (p) => rate(p, p.influence ?? 0, p.last_influence ?? 0),
    format: one,
  },
  {
    key: "ict_index",
    label: "ICT",
    hint: "Influence, Creativity and Threat combined",
    get: (p) => p.ict_index,
    format: one,
  },
  {
    key: "defensive_contribution_per_90",
    label: "Def. actions / 90",
    short: "Def/90",
    hint: "Tackles, recoveries, clearances, blocks and interceptions per ninety. Scores FPL points for defenders and midfielders",
    get: (p) => rate(p, p.defensive_contribution ?? 0, p.last_defensive_contribution ?? 0),
    format: one,
    positions: ["DEF", "MID"],
  },
  {
    key: "clean_sheets_per_90",
    label: "Clean sheets / 90",
    short: "CS/90",
    hint: "Clean sheets per ninety minutes",
    get: (p) => rate(p, p.clean_sheets ?? 0, p.last_clean_sheets ?? 0),
    format: two,
    positions: ["GKP", "DEF", "MID"],
  },
  {
    key: "expected_goals_conceded_per_90",
    label: "xGC / 90",
    short: "xGC/90",
    hint: "Expected goals conceded per ninety while on the pitch. Lower is better",
    get: (p) => p.expected_goals_conceded_per_90,
    format: two,
    lowerIsBetter: true,
    positions: ["GKP", "DEF", "MID"],
  },
  {
    key: "saves_per_90",
    label: "Saves / 90",
    short: "Saves/90",
    hint: "Saves per ninety minutes",
    get: (p) => rate(p, p.saves ?? 0, p.last_saves ?? 0),
    format: two,
    positions: ["GKP"],
  },
  {
    key: "bonus",
    label: "Bonus",
    hint: "Bonus points earned",
    get: (p) => rate(p, p.bonus ?? 0, p.last_bonus ?? 0),
    format: int,
  },
  {
    key: "price",
    label: "Price",
    hint: "Current price in millions",
    get: (p) => p.price,
    format: (v) => `£${v.toFixed(1)}m`,
  },
  {
    key: "selected_by_percent",
    label: "Ownership",
    hint: "Percentage of managers who own this player",
    get: (p) => p.selected_by_percent,
    format: (v) => `${v.toFixed(1)}%`,
  },
  {
    key: "points_per_million",
    label: "Points / £m",
    hint: "Total points divided by current price",
    get: (p) => (p.price > 0 ? p.total_points / p.price : 0),
    format: one,
  },
];

export const METRICS_BY_KEY = new Map(METRICS.map((m) => [m.key, m]));

export function metricsFor(position: Position): Metric[] {
  return METRICS.filter((m) => !m.positions || m.positions.includes(position));
}

/**
 * The six axes a radar shows for a given position.
 *
 * Different positions earn points in different ways, so comparing a defender
 * on xG alone would be close to meaningless. Each set covers the ways that
 * position actually scores.
 */
export const RADAR_AXES: Record<Position, string[]> = {
  GKP: [
    "saves_per_90",
    "clean_sheets_per_90",
    "expected_goals_conceded_per_90",
    "points_per_game",
    "bonus",
    "minutes",
  ],
  // Defensive work and clean sheets first: they are most of a defender's
  // points. Bonus in place of minutes, which every nailed starter maxes out.
  DEF: [
    "defensive_contribution_per_90",
    "clean_sheets_per_90",
    "expected_goals_conceded_per_90",
    "expected_goal_involvements_per_90",
    "bonus",
    "points_per_game",
  ],
  MID: [
    "expected_goals_per_90",
    "expected_assists_per_90",
    "threat_per_90",
    "creativity_per_90",
    "defensive_contribution_per_90",
    "points_per_game",
  ],
  FWD: [
    "expected_goals_per_90",
    "expected_assists_per_90",
    "threat_per_90",
    "creativity_per_90",
    "points_per_game",
    "minutes",
  ],
};

/**
 * Rank a value against a population, 0 to 1.
 *
 * Percentiles rather than raw values because the axes have wildly different
 * units — xG per 90 tops out near 1, threat per 90 near 100. Plotting those on
 * shared axes without normalising would make every radar the same shape.
 *
 * The comparison population is players of the same position with meaningful
 * minutes: ranking a striker against goalkeepers, or against someone with
 * twenty minutes all season, tells you nothing.
 */
export function percentileRank(value: number, sorted: number[], lowerIsBetter = false): number {
  if (sorted.length === 0) return 0;

  // Count how many the value beats. Binary search would be faster, but these
  // arrays are a few hundred long and this runs on a handful of players.
  let below = 0;
  for (const other of sorted) {
    if (other < value) below += 1;
  }

  const rank = below / sorted.length;
  return lowerIsBetter ? 1 - rank : rank;
}

/** Minutes below which a player's rates are too noisy to rank. */
export const MIN_MINUTES_FOR_RANKING = 450;

/**
 * Build the sorted value arrays each metric is ranked against.
 *
 * Computed once for a whole page rather than per player, since every radar and
 * scatter point on screen ranks against the same population.
 */
export function buildPopulation(
  players: Player[],
  position: Position,
): Map<string, number[]> {
  const peers = players.filter(
    (p) =>
      p.position === position && !hasLeft(p) && evidenceMinutes(p) >= MIN_MINUTES_FOR_RANKING,
  );

  const population = new Map<string, number[]>();
  for (const metric of metricsFor(position)) {
    population.set(
      metric.key,
      peers.map((p) => metric.get(p)).sort((a, b) => a - b),
    );
  }

  return population;
}
