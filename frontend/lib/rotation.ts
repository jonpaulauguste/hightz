/**
 * Rotation pairs: two players who cover each other's bad weeks.
 *
 * Own both, start whichever has the better week, bench the other. A good pair
 * rarely has a hard fixture in the same gameweek, so the slot never does. It
 * works for players you would be comfortable benching, and what makes a player
 * unbenchable is his price and his underlying numbers. The price is a filter;
 * the numbers are already in the projections, and a player good enough to
 * start every week fails the rule that both halves of a pair get their starts
 * (MIN_START_SHARE) — he is a replacement for his partner, not a rotation.
 * Set-piece duty is not a reason on its own: Groß, benched against Arsenal,
 * still scored a penalty off plenty of benches.
 *
 * Two ways to judge a pair, because they answer slightly different questions:
 *
 * - **Model points:** each week, start whoever the Scout expects to score
 *   more. The pair is worth the sum of those picks; the *rotation gain* is how
 *   much that beats simply starting the better of the two every week.
 * - **Fixture difficulty:** each week, start whoever has the easier fixture
 *   by FPL's rating — the classic club-level rotation. Judged by *clashes*,
 *   weeks when both are hard (4 or 5, or a blank), then by how easy the
 *   easier fixture is on average.
 */

import type { Position } from "./types";

/** A fixture this hard or harder, or a blank, is a week you want to bench. */
export const HARD = 4;

/** A blank ranks below the hardest fixture: nothing to play for at all. */
const BLANK = 6;

/** Averaging at least this many points a week marks a regular starter. */
export const MIN_WEEKLY_POINTS = 2;

/**
 * Each player must start at least this share of the weeks for the pair to be
 * a rotation. Without it the "best pairs" are a strong player plus anyone,
 * with the partner benched every week: a replacement, not a rotation.
 */
export const MIN_START_SHARE = 1 / 3;

export type RotationMode = "points" | "fixtures";

export interface RotationPlayer {
  id: number;
  name: string;
  code: number;
  team: string;
  teamCode: number | null;
  position: Position;
  price: number;
  /** Every first-choice set-piece duty, for display. */
  setPieces: string[];
  /** The Scout's expected points, one per upcoming gameweek. */
  xp: number[];
}

/** One gameweek of a club's fixtures: mean difficulty (null for a blank) and a label. */
export interface WeekFixture {
  difficulty: number | null;
  label: string;
}

export interface PairScore {
  a: RotationPlayer;
  b: RotationPlayer;
  /** Expected points from starting the better of the two each week. */
  points: number;
  /** How much rotating beats starting the stronger player every week. */
  gain: number;
  /** Weeks when both fixtures are hard or blank. */
  clashes: number;
  /** Mean difficulty of the fixture you would start, a blank counting 6. */
  meanBest: number;
  /** Who to start each week: "a" or "b". */
  picks: Array<"a" | "b">;
  /** Weeks each would start. */
  starts: { a: number; b: number };
  cost: number;
}

/**
 * Which positions rotate with which. Only players who score the same way can
 * be weighed against each other week to week: a defender's points come from
 * clean sheets and defensive work, an attacker's from goals and assists, so a
 * defender is rotated with a defender. Midfielders and forwards both live on
 * goal involvements, and a formation change swaps one for the other.
 */
const ROTATION_GROUP: Record<Position, string> = { GKP: "keepers", DEF: "defenders", MID: "attackers", FWD: "attackers" };

/** Same rotation group (see ROTATION_GROUP), and never clubmates, who share every fixture. */
export function canRotate(a: RotationPlayer, b: RotationPlayer): boolean {
  if (a.id === b.id || a.team === b.team) return false;
  return ROTATION_GROUP[a.position] === ROTATION_GROUP[b.position];
}

const hard = (difficulty: number | null) => difficulty === null || difficulty >= HARD;
const rank = (difficulty: number | null) => difficulty ?? BLANK;

/**
 * Score one pair over the first `weeks` gameweeks.
 *
 * @param fixtures Club short name to its fixtures, one entry per gameweek.
 * @param mode Which of the two decides who starts each week.
 */
export function scorePair(
  a: RotationPlayer,
  b: RotationPlayer,
  fixtures: Record<string, WeekFixture[]>,
  weeks: number,
  mode: RotationMode,
): PairScore {
  let points = 0;
  let totalA = 0;
  let totalB = 0;
  let clashes = 0;
  let best = 0;
  const picks: Array<"a" | "b"> = [];

  for (let week = 0; week < weeks; week++) {
    const xpA = a.xp[week] ?? 0;
    const xpB = b.xp[week] ?? 0;
    const fa = fixtures[a.team]?.[week]?.difficulty ?? null;
    const fb = fixtures[b.team]?.[week]?.difficulty ?? null;

    const pick: "a" | "b" =
      mode === "points"
        ? xpA >= xpB
          ? "a"
          : "b"
        : rank(fa) !== rank(fb)
          ? rank(fa) < rank(fb)
            ? "a"
            : "b"
          : xpA >= xpB
            ? "a"
            : "b";

    picks.push(pick);
    points += pick === "a" ? xpA : xpB;
    totalA += xpA;
    totalB += xpB;
    if (hard(fa) && hard(fb)) clashes += 1;
    best += Math.min(rank(fa), rank(fb));
  }

  const round1 = (value: number) => Math.round(value * 10) / 10;
  return {
    a,
    b,
    points: round1(points),
    gain: round1(points - Math.max(totalA, totalB)),
    clashes,
    meanBest: weeks > 0 ? Math.round((best / weeks) * 100) / 100 : 0,
    picks,
    starts: { a: picks.filter((p) => p === "a").length, b: picks.filter((p) => p === "b").length },
    cost: round1(a.price + b.price),
  };
}

/** Does each player start often enough for the pair to be a real rotation? */
export function rotates(score: PairScore, weeks: number): boolean {
  const needed = Math.ceil(weeks * MIN_START_SHARE);
  return score.starts.a >= needed && score.starts.b >= needed;
}

export interface PairQuery {
  mode: RotationMode;
  weeks: number;
  /** Most either player may cost, in £m. */
  maxPrice: number;
  positions: Position[];
  /** Only pairs containing this player; he is exempt from the other filters. */
  anchor?: number | null;
  limit: number;
}

/** Can this player be part of a pair under the query's filters? */
export function eligible(player: RotationPlayer, query: PairQuery): boolean {
  const weeks = Math.max(query.weeks, 1);
  const mean = player.xp.slice(0, weeks).reduce((sum, x) => sum + x, 0) / weeks;
  return (
    player.price <= query.maxPrice &&
    query.positions.includes(player.position) &&
    mean >= MIN_WEEKLY_POINTS
  );
}

/**
 * The best pairs for a query, best first. Only real rotations: each player
 * starts at least a third of the weeks (MIN_START_SHARE).
 *
 * Model mode ranks by points from the pair, then fewest clashes. Fixture
 * mode ranks by fewest clashes, then the easiest average fixture, and keeps
 * one pair per pair of clubs — every pair from the same two clubs has the
 * same fixtures, so a list of them would repeat one answer.
 */
export function bestPairs(
  players: RotationPlayer[],
  fixtures: Record<string, WeekFixture[]>,
  query: PairQuery,
): PairScore[] {
  const pool = players.filter((p) => eligible(p, query) || p.id === query.anchor);
  const anchor = query.anchor != null ? pool.find((p) => p.id === query.anchor) : undefined;

  const scores: PairScore[] = [];
  const firstHalf = anchor ? [anchor] : pool;
  for (let i = 0; i < firstHalf.length; i++) {
    const a = firstHalf[i];
    const partners = anchor ? pool : pool.slice(i + 1);
    for (const b of partners) {
      if (!canRotate(a, b)) continue;
      if (anchor && b.id !== anchor.id && !eligible(b, query)) continue;
      const score = scorePair(a, b, fixtures, query.weeks, query.mode);
      if (rotates(score, query.weeks)) scores.push(score);
    }
  }

  if (query.mode === "points") {
    scores.sort((x, y) => y.points - x.points || x.clashes - y.clashes);
    return scores.slice(0, query.limit);
  }

  scores.sort((x, y) => x.clashes - y.clashes || x.meanBest - y.meanBest || y.points - x.points);
  if (anchor) return scores.slice(0, query.limit);

  const seen = new Set<string>();
  const unique: PairScore[] = [];
  for (const score of scores) {
    const clubs = `${[score.a.team, score.b.team].sort().join("|")}|${score.a.position === "GKP"}`;
    if (seen.has(clubs)) continue;
    seen.add(clubs);
    unique.push(score);
    if (unique.length === query.limit) break;
  }
  return unique;
}
