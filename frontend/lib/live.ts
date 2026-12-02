/**
 * Scoring a gameweek while it is still being played.
 *
 * Everything else on this site is static: the pipeline runs, writes JSON, and
 * the pages are built from it. That is the right default for data that changes
 * once a week — but a live score changes every few minutes, and a table that
 * is three hours stale during a Saturday afternoon is worse than no table.
 *
 * So this is the one part of Hightz that reads on demand. The browser asks our
 * own route handler, the handler asks FPL, and the arithmetic below turns the
 * answer into a score. No database, no cron, nothing to keep in sync.
 *
 * Two things it deliberately does not do:
 *
 * - **Auto-substitutions.** FPL only applies them when a gameweek finalises,
 *   and so does the official app. Showing them early would mean inventing a
 *   score the game does not agree with.
 * - **Provisional bonus after it is published.** Once the real bonus lands it
 *   is already inside `total_points`, and adding an estimate on top would
 *   double-count it. See lib/bonus.ts.
 */

/** Where a fixture is in its life. */
export type FixtureState = "upcoming" | "live" | "finished";

export interface LiveFixture {
  id: number;
  teamH: number;
  teamA: number;
  started: boolean;
  finished: boolean;
  minutes: number;
  scoreH: number | null;
  scoreA: number | null;
}

/** One player's live contribution. */
export interface LivePlayerStat {
  minutes: number;
  /** Live points as FPL reports them — includes bonus only once published. */
  points: number;
  bps: number;
  /** Bonus not yet reflected in `points`. Zero once the real figure lands. */
  provisionalBonus: number;
  /** Where the points came from, summed over a double gameweek. Lines worth zero are left out. */
  breakdown?: PointsLine[];
}

/** One line of a player's score: "Goals scored, 1, 5 pts". */
export interface PointsLine {
  /** FPL's identifier, such as "goals_scored" or "defensive_contribution". */
  stat: string;
  value: number;
  points: number;
}

export interface LiveSnapshot {
  gameweek: number;
  updatedAt: string;
  fixtures: LiveFixture[];
  /** Element id to live stats. Absent means the player has not featured. */
  players: Record<string, LivePlayerStat>;
  /** Element id to team id, so a player can be matched to their fixture. */
  teams: Record<string, number>;
}

export interface Pick {
  element: number;
  position: number;
  multiplier: number;
  is_captain: boolean;
  is_vice_captain: boolean;
}

export interface EntryScore {
  /** Live gameweek points, after the transfer hit. Used for totals and ranks. */
  points: number;
  /**
   * Live gameweek points before the transfer hit: the number FPL itself
   * headlines, with the hit shown beside it. What a manager compares us with.
   */
  gross: number;
  /** How much of that is still an estimate rather than a published figure. */
  provisionalBonus: number;
  benchPoints: number;
  transferCost: number;
  /** Starters whose matches are over. */
  played: number;
  /** Starters on the pitch right now. */
  live: number;
  /** Starters whose match has not kicked off. */
  toPlay: number;
  captain: { element: number; points: number; multiplier: number } | null;
}

const EMPTY_STAT: LivePlayerStat = { minutes: 0, points: 0, bps: 0, provisionalBonus: 0 };

export function fixtureState(fixture: LiveFixture): FixtureState {
  if (fixture.finished) return "finished";
  return fixture.started ? "live" : "upcoming";
}

/**
 * Where a player is in their gameweek.
 *
 * Derived from their club's fixtures rather than from whether they have
 * appeared in the live feed. A player whose team has finished but who never
 * came on has played their part — counting them as "still to play" would tell
 * a manager they have points coming when they do not.
 *
 * In a double gameweek a player is "finished" only when both matches are.
 */
export function playerState(teamId: number | undefined, fixtures: LiveFixture[]): FixtureState {
  if (teamId === undefined) return "upcoming";

  const theirs = fixtures.filter((f) => f.teamH === teamId || f.teamA === teamId);
  if (theirs.length === 0) return "upcoming";

  if (theirs.some((f) => fixtureState(f) === "live")) return "live";
  if (theirs.every((f) => f.finished)) return "finished";
  return "upcoming";
}

export function playerStat(snapshot: LiveSnapshot, element: number): LivePlayerStat {
  return snapshot.players[String(element)] ?? EMPTY_STAT;
}

/** Live points for one player, with provisional bonus folded in. */
export function livePoints(stat: LivePlayerStat): number {
  return stat.points + stat.provisionalBonus;
}

/**
 * Score one manager's picks against a live snapshot.
 *
 * @param picks The manager's 15, with multipliers. Bench Boost and Triple
 *   Captain need no special handling — FPL encodes both in the multipliers.
 * @param snapshot Live stats for the gameweek.
 * @param transferCost Points deducted for extra transfers, as a positive number.
 */
export function scorePicks(
  picks: Pick[],
  snapshot: LiveSnapshot,
  transferCost = 0,
): EntryScore {
  let points = 0;
  let provisionalBonus = 0;
  let benchPoints = 0;
  let played = 0;
  let live = 0;
  let toPlay = 0;
  let captain: EntryScore["captain"] = null;

  for (const pick of picks) {
    const stat = playerStat(snapshot, pick.element);
    const scored = livePoints(stat);

    if (pick.multiplier === 0) {
      benchPoints += scored;
      continue;
    }

    points += scored * pick.multiplier;
    provisionalBonus += stat.provisionalBonus * pick.multiplier;

    const state = playerState(snapshot.teams[String(pick.element)], snapshot.fixtures);
    if (state === "finished") played += 1;
    else if (state === "live") live += 1;
    else toPlay += 1;

    if (pick.is_captain) {
      captain = { element: pick.element, points: scored * pick.multiplier, multiplier: pick.multiplier };
    }
  }

  return {
    points: points - transferCost,
    gross: points,
    provisionalBonus,
    benchPoints,
    transferCost,
    played,
    live,
    toPlay,
    captain,
  };
}

export interface Standing {
  entry: number;
  entryName: string;
  playerName: string;
  /** Rank as FPL last published it. */
  rank: number;
  lastRank: number;
  /** Season total as published, which excludes anything still being played. */
  total: number;
  /** This gameweek's score as published — stale during a live gameweek. */
  eventTotal: number;
}

export interface LiveStanding extends Standing {
  score: EntryScore | null;
  /** Season total with this gameweek's live score swapped in. */
  liveTotal: number;
  /** Position once everyone is re-ranked on liveTotal. */
  livePosition: number;
  /** Places gained or lost against the published rank. */
  movement: number;
}

/**
 * Re-rank a mini-league on live scores.
 *
 * The published `total` either excludes the current gameweek or contains a
 * figure that is minutes out of date, and there is no flag saying which. The
 * fix works either way: take their published `event_total` back out, then add
 * what we just computed. If FPL had not counted the gameweek yet, `event_total`
 * is zero and nothing is removed.
 */
export function rankLive(
  standings: Standing[],
  scores: Map<number, EntryScore>,
): LiveStanding[] {
  const withTotals = standings.map((standing) => {
    const score = scores.get(standing.entry) ?? null;
    const liveTotal = score
      ? standing.total - standing.eventTotal + score.points
      : standing.total;

    return { ...standing, score, liveTotal, livePosition: 0, movement: 0 };
  });

  // Ties keep the published order, which is how FPL breaks them.
  withTotals.sort((a, b) => b.liveTotal - a.liveTotal || a.rank - b.rank);

  return withTotals.map((row, index) => ({
    ...row,
    livePosition: index + 1,
    movement: row.rank - (index + 1),
  }));
}
