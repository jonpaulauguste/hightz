/**
 * Head-to-head leagues, live.
 *
 * In a head-to-head league every manager plays one other each gameweek: the
 * higher score wins three league points, a tie gives one each. The table FPL
 * publishes only counts a match once the gameweek is final, so while it is
 * being played the table is a week behind. Scoring both sides live answers
 * the only question that matters on a Saturday: am I winning?
 *
 * Whether FPL has counted a match yet is read from the match itself: once it
 * has, exactly one of win, draw or loss is set for each side. A counted match
 * is already in the published total and is not added again.
 */

import type { EntryScore } from "./live";

/** One side of a head-to-head match, as FPL publishes it. */
export interface H2HSide {
  entry: number;
  entryName: string;
  playerName: string;
  /** Points FPL has published for this gameweek; stale while it is live. */
  points: number;
}

export interface H2HMatch {
  id: number;
  home: H2HSide;
  /** Null for a bye. */
  away: H2HSide | null;
  /** FPL has settled this match and counted it in the table. */
  counted: boolean;
}

/** A row of the published head-to-head table. */
export interface H2HStanding {
  entry: number;
  entryName: string;
  playerName: string;
  rank: number;
  lastRank: number;
  /** League points: three for a win, one for a draw. */
  total: number;
  won: number;
  drawn: number;
  lost: number;
  /** Season points scored, the tie-break. */
  pointsFor: number;
}

export interface LiveSide extends H2HSide {
  score: EntryScore | null;
  /** The live gameweek score, after hits, or the published one if not scored. */
  live: number;
}

export interface LiveMatch {
  id: number;
  home: LiveSide;
  away: LiveSide | null;
  counted: boolean;
  /** Who is ahead right now: the winning entry, "draw", or null for a bye. */
  leader: number | "draw" | null;
}

export interface LiveH2HStanding extends H2HStanding {
  /** League points with this gameweek's match as it stands. */
  liveTotal: number;
  livePointsFor: number;
  livePosition: number;
  movement: number;
  /** This gameweek's result as it stands, if not yet counted. */
  pending: "W" | "D" | "L" | null;
}

function side(raw: H2HSide, scores: Map<number, EntryScore>): LiveSide {
  const score = scores.get(raw.entry) ?? null;
  return { ...raw, score, live: score ? score.points : raw.points };
}

/** Each match with both sides' live scores, and who leads. */
export function liveMatches(matches: H2HMatch[], scores: Map<number, EntryScore>): LiveMatch[] {
  return matches.map((match) => {
    const home = side(match.home, scores);
    const away = match.away ? side(match.away, scores) : null;
    const leader = away
      ? home.live === away.live
        ? "draw"
        : home.live > away.live
          ? home.entry
          : away.entry
      : null;
    return { id: match.id, home, away, counted: match.counted, leader };
  });
}

/**
 * The head-to-head table as it would stand if every match ended now.
 *
 * Ranked on league points, then points scored, as FPL ranks it. Ties beyond
 * that keep the published order.
 */
export function rankH2H(standings: H2HStanding[], matches: LiveMatch[]): LiveH2HStanding[] {
  const pending = new Map<number, { result: "W" | "D" | "L"; points: number }>();

  for (const match of matches) {
    if (match.counted || !match.away || match.leader === null) continue;
    for (const me of [match.home, match.away]) {
      const result = match.leader === "draw" ? "D" : match.leader === me.entry ? "W" : "L";
      pending.set(me.entry, { result, points: me.live });
    }
  }

  const rows = standings.map((row) => {
    const mine = pending.get(row.entry);
    const add = mine ? (mine.result === "W" ? 3 : mine.result === "D" ? 1 : 0) : 0;
    return {
      ...row,
      liveTotal: row.total + add,
      livePointsFor: row.pointsFor + (mine?.points ?? 0),
      pending: mine?.result ?? null,
      livePosition: 0,
      movement: 0,
    };
  });

  rows.sort((a, b) => b.liveTotal - a.liveTotal || b.livePointsFor - a.livePointsFor || a.rank - b.rank);

  return rows.map((row, index) => ({ ...row, livePosition: index + 1, movement: row.rank - (index + 1) }));
}
