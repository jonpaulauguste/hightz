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
 * Auto-substitutions are applied provisionally, and only once they are
 * certain: a starter is replaced when every match of his is over and he did
 * not play, by the first bench player who has already played and keeps the
 * formation legal. FPL applies the same rule when the gameweek finalises
 * (see `autoSubs`), so the live score agrees with the final one sooner.
 *
 * One thing it deliberately does not do:
 *
 * - **Provisional bonus after it is published.** Once the real bonus lands it
 *   is already inside `total_points`, and adding an estimate on top would
 *   double-count it. See lib/bonus.ts.
 */

import type { Position } from "./types";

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
  /** Element id to position, for the formation rule in auto-substitution. */
  positions?: Record<string, Position>;
}

export interface Pick {
  element: number;
  position: number;
  multiplier: number;
  is_captain: boolean;
  is_vice_captain: boolean;
}

/** A substitution FPL will make, or has made: `in` replaces `out` in the eleven. */
export interface AutoSub {
  out: number;
  in: number;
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
  /** Substitutions applied ahead of FPL, because they are already certain. */
  autoSubs?: AutoSub[];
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

/** The fewest of each outfield position a legal eleven can have. */
const MIN_IN_XI: Record<Position, number> = { GKP: 1, DEF: 3, MID: 2, FWD: 1 };

/**
 * A player's part in the gameweek is over and he never played: every match of
 * his club's is finished, or his club has no match at all, and he has no
 * minutes. Only then is it certain FPL will take him off.
 */
function didNotPlay(element: number, snapshot: LiveSnapshot): boolean {
  if (playerStat(snapshot, element).minutes > 0) return false;
  const team = snapshot.teams[String(element)];
  if (team === undefined) return false;
  const theirs = snapshot.fixtures.filter((f) => f.teamH === team || f.teamA === team);
  return theirs.every((f) => f.finished);
}

/**
 * Apply FPL's automatic substitutions as far as they are already certain.
 *
 * FPL's rules, applied when a gameweek finalises:
 * - a starter who played no minutes is replaced by the first bench player, in
 *   bench order, who played and keeps the eleven legal (one goalkeeper, at
 *   least three defenders, two midfielders and one forward); a goalkeeper only
 *   by the bench goalkeeper;
 * - if the captain played no minutes, the vice-captain takes the armband's
 *   multiplier.
 *
 * Provisionally, a bench player whose matches are not over and who has not
 * yet come on blocks his place in the order: FPL would wait for him, and so
 * does this. A substitution is only made once it cannot change.
 *
 * With Bench Boost every player already scores, so only the armband moves.
 * After finalising, FPL's picks already show its substitutions; a call with
 * those picks finds nothing more to do.
 *
 * @returns The picks with multipliers moved, and the substitutions made.
 */
export function autoSubs(
  picks: Pick[],
  snapshot: LiveSnapshot,
  chip: string | null = null,
): { picks: Pick[]; subs: AutoSub[] } {
  const positions = snapshot.positions ?? {};
  const out = picks.map((pick) => ({ ...pick }));
  const subs: AutoSub[] = [];

  // A pick whose position we do not know (a player since removed from the
  // game) makes the formation rule unknowable; leave the team as picked.
  if (!out.every((pick) => positions[String(pick.element)])) return { picks: out, subs };

  const positionOf = (pick: Pick) => positions[String(pick.element)];

  if (chip !== "bboost") {
    const starters = out.filter((pick) => pick.multiplier > 0).sort((a, b) => a.position - b.position);
    const bench = out.filter((pick) => pick.multiplier === 0).sort((a, b) => a.position - b.position);
    const used = new Set<number>();

    for (const starter of starters) {
      if (!didNotPlay(starter.element, snapshot)) continue;
      const startingPosition = positionOf(starter);

      for (const reserve of bench) {
        if (used.has(reserve.element)) continue;
        const reservePosition = positionOf(reserve);
        if ((startingPosition === "GKP") !== (reservePosition === "GKP")) continue;

        // Still to play, or playing without having come on yet: FPL waits.
        if (playerStat(snapshot, reserve.element).minutes === 0 && !didNotPlay(reserve.element, snapshot)) break;
        if (playerStat(snapshot, reserve.element).minutes === 0) continue;

        const eleven = out.filter((pick) => pick.multiplier > 0 && pick !== starter).map(positionOf);
        eleven.push(reservePosition);
        const legal = (Object.keys(MIN_IN_XI) as Position[]).every(
          (position) => eleven.filter((p) => p === position).length >= MIN_IN_XI[position],
        );
        if (!legal) continue;

        reserve.multiplier = 1;
        starter.multiplier = 0;
        used.add(reserve.element);
        subs.push({ out: starter.element, in: reserve.element });
        break;
      }
    }
  }

  // The armband: if the captain did not play, the vice-captain takes its
  // multiplier, provided he is in the eleven (perhaps by a substitution
  // above). If he then does not play either, double nothing is nothing.
  const captain = out.find((pick) => pick.is_captain);
  const vice = out.find((pick) => pick.is_vice_captain);
  const armband = picks.find((pick) => pick.is_captain)?.multiplier ?? 0;
  if (captain && vice && armband > 1 && vice.multiplier > 0 && didNotPlay(captain.element, snapshot)) {
    vice.multiplier = armband;
    if (captain.multiplier > 0) captain.multiplier = 1;
  }

  return { picks: out, subs };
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
  original: Pick[],
  snapshot: LiveSnapshot,
  transferCost = 0,
  chip: string | null = null,
): EntryScore {
  const { picks, subs } = autoSubs(original, snapshot, chip);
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

    if (pick.multiplier > 1) {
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
    ...(subs.length > 0 ? { autoSubs: subs } : {}),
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
  /** Places above this page of the table, for page two onwards. */
  offset = 0,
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
    livePosition: offset + index + 1,
    movement: row.rank - (offset + index + 1),
  }));
}
