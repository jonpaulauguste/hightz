/**
 * Rotations, club by club: two clubs whose bad weeks don't overlap.
 *
 * Own a player from each, start whichever club has the better week, bench the
 * other, and the slot never has a bad fixture. Fixtures belong to clubs, so
 * this is a question about clubs first. Once two clubs fit, there are several
 * ways to use them — two keepers, two defenders, a midfielder and a forward —
 * so the finder ranks pairs of clubs and then suggests players from each.
 *
 * Three ways to judge a pair of clubs:
 *
 * - **Fixture difficulty** (FPL's rating): start the easier fixture; judged
 *   by *clashes*, weeks when both are hard (4 or 5, or a blank), then how
 *   easy the easier fixture is on average. The classic view.
 * - **Clean sheets** (the Scout's odds): start the club likelier to keep one.
 *   For keepers and defenders.
 * - **Goals** (the Scout's expected goals): start the club likelier to score.
 *   For midfielders and forwards.
 *
 * Only real rotations count: each club must be the one to start in at least
 * a third of the weeks. Otherwise the best "pairs" are the one club with the
 * kindest run plus a passenger that never gets picked.
 */

import type { SetPiece } from "./set-pieces";
import type { Position } from "./types";

/** A fixture this hard or harder, or a blank, is a week you want to bench. */
export const HARD = 4;

/** A blank ranks below the hardest fixture: nothing to play for at all. */
const BLANK = 6;

/** Averaging at least this many projected points a week marks a regular starter. */
export const MIN_WEEKLY_POINTS = 2;

/** Each club must be the pick in at least this share of weeks. */
export const MIN_START_SHARE = 1 / 3;

export type RotationMeasure = "fixtures" | "cleanSheets" | "goals";

/**
 * The groups that rotate among themselves. A defender's points come from
 * clean sheets and defensive work, an attacker's from goals and assists, so
 * nobody weighs one against the other; midfielders and forwards both live on
 * goal involvements, and a formation change swaps one for the other.
 */
export const GROUPS = {
  keepers: ["GKP"],
  defenders: ["DEF"],
  attackers: ["MID", "FWD"],
} as const satisfies Record<string, readonly Position[]>;
export type RotationGroup = keyof typeof GROUPS;

/** One club's gameweek: difficulty (mean over a double, null for a blank), odds, and a label. */
export interface WeekFixture {
  difficulty: number | null;
  label: string;
  /** Expected clean sheets: the chance of one, summed over a double gameweek. */
  cleanSheets: number;
  /** Expected goals for, summed over a double gameweek. */
  goals: number;
}

export interface RotationPlayer {
  id: number;
  name: string;
  code: number;
  team: string;
  position: Position;
  price: number;
  /** Every first-choice set-piece duty, for display. */
  setPieces: SetPiece[];
  /** The Scout's expected points, one per upcoming gameweek. */
  xp: number[];
}

export interface ClubPairScore {
  a: string;
  b: string;
  /** Which club to start each week. */
  picks: Array<"a" | "b">;
  starts: { a: number; b: number };
  /** Weeks when both fixtures are hard or blank. */
  clashes: number;
  /** Hard or blank weeks for each club on its own. */
  hard: { a: number; b: number };
  /** Mean difficulty of the fixture you would start (a blank counts 6). */
  meanDifficulty: number;
  /** Mean expected clean sheets a week from the club you would start. */
  cleanSheets: number;
  /** Mean expected goals a week from the club you would start. */
  goals: number;
  /** The same two means for the better club on its own, for comparison. */
  alone: { cleanSheets: number; goals: number };
}

const isHard = (difficulty: number | null) => difficulty === null || difficulty >= HARD;
const rank = (difficulty: number | null) => difficulty ?? BLANK;
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Which of two weeks to start. Each measure decides first; ties fall to the
 * easier fixture, then the likelier clean sheet, then the likelier goals. FPL's
 * difficulty is a 1-5 scale, so two "2"s are common, and the odds tell them
 * apart better than list order would.
 */
function pick(a: WeekFixture | undefined, b: WeekFixture | undefined, measure: RotationMeasure): "a" | "b" {
  const keys: Array<(w: WeekFixture | undefined) => number> = [
    (w) => -rank(w?.difficulty ?? null),
    (w) => w?.cleanSheets ?? 0,
    (w) => w?.goals ?? 0,
  ];
  const order =
    measure === "cleanSheets" ? [keys[1], keys[0], keys[2]] : measure === "goals" ? [keys[2], keys[0], keys[1]] : keys;
  for (const key of order) {
    if (key(a) !== key(b)) return key(a) > key(b) ? "a" : "b";
  }
  return "a";
}

/**
 * Score one pair of clubs over the first `weeks` gameweeks.
 *
 * @param fixtures Club short name to its weeks, one entry per gameweek.
 */
export function scoreClubPair(
  a: string,
  b: string,
  fixtures: Record<string, WeekFixture[]>,
  weeks: number,
  measure: RotationMeasure,
): ClubPairScore {
  const picks: Array<"a" | "b"> = [];
  let clashes = 0;
  let hardA = 0;
  let hardB = 0;
  let difficulty = 0;
  let cleanSheets = 0;
  let goals = 0;
  const alone = { a: { cleanSheets: 0, goals: 0 }, b: { cleanSheets: 0, goals: 0 } };

  for (let week = 0; week < weeks; week++) {
    const fa = fixtures[a]?.[week];
    const fb = fixtures[b]?.[week];
    const choice = pick(fa, fb, measure);
    const chosen = choice === "a" ? fa : fb;
    picks.push(choice);

    const hardForA = isHard(fa?.difficulty ?? null);
    const hardForB = isHard(fb?.difficulty ?? null);
    if (hardForA) hardA += 1;
    if (hardForB) hardB += 1;
    if (hardForA && hardForB) clashes += 1;

    difficulty += rank(chosen?.difficulty ?? null);
    cleanSheets += chosen?.cleanSheets ?? 0;
    goals += chosen?.goals ?? 0;
    alone.a.cleanSheets += fa?.cleanSheets ?? 0;
    alone.a.goals += fa?.goals ?? 0;
    alone.b.cleanSheets += fb?.cleanSheets ?? 0;
    alone.b.goals += fb?.goals ?? 0;
  }

  const per = (total: number) => (weeks > 0 ? round2(total / weeks) : 0);
  return {
    a,
    b,
    picks,
    starts: { a: picks.filter((p) => p === "a").length, b: picks.filter((p) => p === "b").length },
    clashes,
    hard: { a: hardA, b: hardB },
    meanDifficulty: per(difficulty),
    cleanSheets: per(cleanSheets),
    goals: per(goals),
    alone: {
      cleanSheets: per(Math.max(alone.a.cleanSheets, alone.b.cleanSheets)),
      goals: per(Math.max(alone.a.goals, alone.b.goals)),
    },
  };
}

/** Does each club get picked often enough for the pair to be a real rotation? */
export function rotates(score: ClubPairScore, weeks: number): boolean {
  const needed = Math.ceil(weeks * MIN_START_SHARE);
  return score.starts.a >= needed && score.starts.b >= needed;
}

export interface ClubPairQuery {
  measure: RotationMeasure;
  weeks: number;
  /** Only pairs including this club. */
  club?: string | null;
  limit: number;
}

/**
 * The best pairs of clubs, best first.
 *
 * Fixture difficulty ranks by fewest clashes, then the easiest average
 * fixture; clean sheets and goals by the better club's odds each week, then
 * fewest clashes.
 */
export function bestClubPairs(
  clubs: string[],
  fixtures: Record<string, WeekFixture[]>,
  query: ClubPairQuery,
): ClubPairScore[] {
  const scores: ClubPairScore[] = [];
  for (let i = 0; i < clubs.length; i++) {
    for (let j = i + 1; j < clubs.length; j++) {
      if (query.club && clubs[i] !== query.club && clubs[j] !== query.club) continue;
      const score = scoreClubPair(clubs[i], clubs[j], fixtures, query.weeks, query.measure);
      if (rotates(score, query.weeks)) scores.push(score);
    }
  }

  const byMeasure: Record<RotationMeasure, (x: ClubPairScore, y: ClubPairScore) => number> = {
    fixtures: (x, y) => x.clashes - y.clashes || x.meanDifficulty - y.meanDifficulty,
    cleanSheets: (x, y) => y.cleanSheets - x.cleanSheets || x.clashes - y.clashes,
    goals: (x, y) => y.goals - x.goals || x.clashes - y.clashes,
  };
  return scores.sort(byMeasure[query.measure]).slice(0, query.limit);
}

/**
 * Players worth considering at one club for one group: regular starters under
 * the price cap, best projected over the horizon first.
 */
export function suggestions(
  players: RotationPlayer[],
  club: string,
  group: RotationGroup,
  { maxPrice, weeks, limit }: { maxPrice: number; weeks: number; limit: number },
): RotationPlayer[] {
  const positions: readonly Position[] = GROUPS[group];
  const total = (p: RotationPlayer) => p.xp.slice(0, weeks).reduce((sum, x) => sum + x, 0);
  return players
    .filter(
      (p) =>
        p.team === club &&
        positions.includes(p.position) &&
        p.price <= maxPrice &&
        total(p) / Math.max(weeks, 1) >= MIN_WEEKLY_POINTS,
    )
    .sort((x, y) => total(y) - total(x))
    .slice(0, limit);
}
