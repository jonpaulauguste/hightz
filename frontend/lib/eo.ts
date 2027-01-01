/**
 * Effective ownership: which band a manager belongs to, how sure the sample
 * is, and where a team's exposure differs from the managers around it.
 */

import { LEGAL_FORMATIONS } from "./squad";
import type { EoBand, Player, Position } from "./types";

/** The band containing a rank, or the lowest band for anyone off the end. */
export function bandForRank<T extends { first: number; last: number }>(
  rank: number,
  bands: T[],
): T | undefined {
  return (
    bands.find((band) => band.first <= rank && rank <= band.last) ??
    bands[bands.length - 1]
  );
}

/** One band's range and next gameweek's effective ownership by player id, for the browser. */
export interface EoBandSummary {
  key: string;
  label: string;
  first: number;
  last: number;
  /** Player id to EO in percent; anyone missing is under 0.1%. */
  eo: Record<number, number>;
}

/**
 * The band to measure differentials against: the one above yours, because
 * those are the managers you are trying to pass. In the top band, the top
 * band itself. With no rank known, the top band.
 */
export function benchmarkBand<T extends { first: number; last: number }>(
  rank: number | null | undefined,
  bands: T[],
): T | undefined {
  if (!rank || rank < 1) return bands[0];
  const at = bands.findIndex((band) => band.first <= rank && rank <= band.last);
  const index = at === -1 ? bands.length - 1 : at;
  return bands[Math.max(0, index - 1)];
}

/**
 * Points a player's projection is worth against a band, if you own and start
 * him: each point gains you `1 - EO/100` of a point on the average manager in
 * it. A 10% EO player's 5 points gain you 4.5; a 150% EO player's lose you
 * 2.5, because the band captains him and you would not be.
 */
export function rankGain(points: number, eo: number): number {
  return points * (1 - eo / 100);
}

/** A player's projected points over the first `weeks` gameweeks of his projection. */
export function pointsAhead(
  player: Pick<Player, "proj">,
  weeks: number,
): number {
  let total = 0;
  for (let i = 0; i < weeks; i++) total += player.proj?.[i] ?? 0;
  return total;
}

export interface Differential {
  id: number;
  xp: number;
  /** EO in the band you are chasing, and in your own. */
  eo: number;
  eoMine: number;
  gain: number;
  /** The band above already owns him more than yours: the climbers are buying. */
  rising: boolean;
}

/**
 * Good players the managers you are chasing mostly do not have: projected
 * points over `weeks`, effective ownership in the benchmark band at or under
 * `threshold`, ranked by what they would gain you on that band (or, with
 * `sort: "xp"`, by projected points alone). Players
 * flagged less than 75% likely to play are left out.
 */
/** One player's line in the differentials table, whatever his ownership. */
export function differentialRow(
  player: Player,
  benchmark: Record<number, number>,
  mine: Record<number, number>,
  weeks: number,
): Differential {
  const xp = pointsAhead(player, weeks);
  const eo = benchmark[player.id] ?? 0;
  const eoMine = mine[player.id] ?? 0;
  return {
    id: player.id,
    xp,
    eo,
    eoMine,
    gain: rankGain(xp, eo),
    rising: eo > eoMine,
  };
}

export function differentials(
  players: Player[],
  benchmark: Record<number, number>,
  mine: Record<number, number>,
  {
    weeks,
    threshold,
    limit = 30,
    sort = "gain",
  }: { weeks: number; threshold: number; limit?: number; sort?: "gain" | "xp" },
): Differential[] {
  return players
    .filter(
      (player) =>
        chanceNow(player.status, player.chance_of_playing_next_round) >= FIT,
    )
    .map((player) => differentialRow(player, benchmark, mine, weeks))
    .filter((row) => row.eo <= threshold && row.xp > 0)
    .sort(
      (a, b) => (sort === "xp" ? b.xp - a.xp : b.gain - a.gain) || a.id - b.id,
    )
    .slice(0, limit);
}

/**
 * The 95% margin of error on an ownership share, in percentage points, at its
 * widest (a 50% share). A sample of 1,000 gives about ±3.1.
 */
export function marginOfError(sampled: number): number {
  if (sampled <= 0) return Infinity;
  return 1.96 * Math.sqrt(0.25 / sampled) * 100;
}

export interface Exposure {
  id: number;
  /** Your multiplier as a percentage: 0 benched or unowned, 100 starting, 200 captain. */
  mine: number;
  /** In your fifteen at all. Tells a benched player apart from one you do not own. */
  owned: boolean;
  eo: number;
  /** Positive: his points gain you ground on this band. Negative: they cost you. */
  net: number;
}

/**
 * How each player's points move you against a band.
 *
 * Every point a player scores is worth `mine - eo` percent of a point to you
 * relative to the average manager in the band: a 150% EO player you do not
 * own costs you 1.5 points for every point he scores.
 */
export function exposure(
  picks: Array<{ element: number; multiplier: number }>,
  band: EoBand,
  { projected = false }: { projected?: boolean } = {},
): Exposure[] {
  const mine = new Map(
    picks.map((pick) => [pick.element, pick.multiplier * 100]),
  );
  const ids = new Set([...mine.keys(), ...band.players.map((p) => p.id)]);
  const eo = new Map(
    band.players.map((p) => [p.id, projected ? (p.projected ?? p.eo) : p.eo]),
  );

  return [...ids].map((id) => {
    const own = mine.get(id) ?? 0;
    const theirs = eo.get(id) ?? 0;
    return {
      id,
      mine: own,
      owned: mine.has(id),
      eo: theirs,
      net: Math.round((own - theirs) * 10) / 10,
    };
  });
}

/**
 * The latest gameweek whose deadline has passed: the one being played, or the
 * last one played. Null before the season's first deadline.
 *
 * Worked out from the deadlines and the time rather than the export's flags,
 * which can be hours behind a deadline.
 */
export function lockedGameweek<T extends { id: number; deadline_time: string }>(
  gameweeks: T[],
  now: number,
): T | null {
  return gameweeks
    .filter((gw) => Date.parse(gw.deadline_time) <= now)
    .reduce<T | null>((latest, gw) => (latest && latest.id > gw.id ? latest : gw), null);
}

export interface SquadRow extends Exposure {
  /** Share of the band owning him, or null if too few to have been sampled. */
  ownedShare: number | null;
}

const PITCH_ORDER: Position[] = ["GKP", "DEF", "MID", "FWD"];

/**
 * Every player in your team against one band: the eleven from goalkeeper to
 * forwards, and the bench in the order you set it.
 *
 * @param picks Your squad, with FPL multipliers (0 on the bench).
 * @param positions Player id to position.
 * @param projected Compare with next gameweek's projected EO.
 */
export function squadRows(
  picks: Array<{ element: number; multiplier: number }>,
  band: EoBand,
  positions: Map<number, Position>,
  options: { projected?: boolean } = {},
): { starters: SquadRow[]; bench: SquadRow[] } {
  const owned = new Map(band.players.map((p) => [p.id, p.owned]));
  const byId = new Map(exposure(picks, band, options).map((row) => [row.id, row]));
  const rows = picks.map((pick) => ({
    ...byId.get(pick.element)!,
    ownedShare: owned.get(pick.element) ?? null,
  }));
  const line = (row: SquadRow) => PITCH_ORDER.indexOf(positions.get(row.id) as Position);
  return {
    starters: rows.filter((r) => r.mine > 0).sort((a, b) => line(a) - line(b)),
    bench: rows.filter((r) => r.mine === 0),
  };
}

/** A player's chance of playing next, as a percentage: unflagged is 100. */
export function chanceNow(status: string, chance: number | null): number {
  return status === "a" ? 100 : (chance ?? 0);
}

/** A flag at or above this still counts as fit: owners start 75% players. */
const FIT = 75;

/**
 * Change in the log-odds that an owner starts a player, per step of FPL's
 * fixture difficulty. Negative: a harder fixture, fewer starts.
 *
 * Estimated from the Gameweek 5 sample by scripts/eo_fixture_effect.py
 * (model-log Experiment 8): -0.74 (95% CI -0.99 to -0.49), across 211
 * player-bands in 10 matches, controlling for position and price, with
 * standard errors clustered by match. Rounded towards zero, since ten matches
 * do not earn a second decimal. Two steps easier takes a player his owners
 * started 30% of the time to about 65%.
 */
export const FIXTURE_EFFECT = -0.7;

const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * A start rate carried from one fixture to another: the same log-odds shift
 * for every player, so a rate near 0 or 1 moves least, as it should — a nailed
 * premium is started against anyone, and a bench fodder against almost no one.
 */
export function shiftForFixture(
  rate: number,
  from: number,
  to: number,
  effect = FIXTURE_EFFECT,
): number {
  const clipped = Math.min(Math.max(rate, 0.01), 0.99);
  return sigmoid(logit(clipped) + effect * (to - from));
}

/** Each player's mean fixture difficulty in a gameweek; null for a blank. */
export type FixtureDifficulty = Map<number, number | null>;

/**
 * Next gameweek's effective ownership in a band, from this one's choices,
 * the change in fixture, and today's injury news.
 *
 * Starts from what managers *chose* for the sampled gameweek (before any
 * automatic subs), then adjusts for what has changed since:
 *
 * - **The fixture.** Owners start a player more against an easier side:
 *   his start rate moves by FIXTURE_EFFECT per step of difficulty between
 *   the two fixtures, with the captaincy moving in step. A blank next week
 *   means nobody's points from him, so no EO.
 * - **Less likely to play than at the deadline:** his owners start him in
 *   proportion. A player who was fit and is now ruled out keeps no starts.
 * - **Back from a knock, or from a blank** (flagged under 75% then, or no
 *   fixture): his owners could not show how often they start him, so he gets
 *   the rate at which owners started similarly popular fit players at his
 *   position, carried to his fixture and scaled by his chance of playing.
 *   Never fewer starts than he actually had.
 *
 * A player back from injury keeps the captaincy he had, which will undercount
 * a returning star; a double gameweek is its mean difficulty, which will
 * undercount the rush to start its players. Transfers made since the deadline
 * are not in the sample, so ownership itself is last week's.
 *
 * @param band One rank band from eo.json.
 * @param chances Player id to chance of playing now (chanceNow).
 * @param positions Player id to position.
 * @param fixtures Difficulty in the sampled gameweek and the next, by player.
 * @returns The band with `projected` and `projectedStarting` on every player.
 */
export function projectBand(
  band: EoBand,
  chances: Map<number, number>,
  positions: Map<number, Position>,
  fixtures?: { then: FixtureDifficulty; next: FixtureDifficulty },
): EoBand {
  const chosen = (p: EoBand["players"][number]) => p.selected ?? p.starting;
  const hadFixture = (id: number) =>
    !fixtures || fixtures.then.get(id) !== null;
  const fit = band.players.filter(
    (p) =>
      (p.chanceAtDeadline ?? 100) >= FIT &&
      (chances.get(p.id) ?? 100) >= FIT &&
      hadFixture(p.id) &&
      p.owned > 0,
  );

  // Of all the owners of comparable fit players, the share who started them,
  // and the (owner-weighted) difficulty of the fixtures they were started for.
  const comparable = (
    player: EoBand["players"][number],
  ): { rate: number; difficulty: number | null } => {
    const position = positions.get(player.id);
    const samePosition = fit.filter((p) => positions.get(p.id) === position);
    const similar = samePosition.filter(
      (p) => p.owned >= player.owned / 2 && p.owned <= player.owned * 2,
    );
    const pool = similar.length > 0 ? similar : samePosition;
    const owned = pool.reduce((sum, p) => sum + p.owned, 0);
    if (owned === 0) return { rate: 0, difficulty: null };
    const rated = pool.filter(
      (p) => typeof fixtures?.then.get(p.id) === "number",
    );
    const ratedOwned = rated.reduce((sum, p) => sum + p.owned, 0);
    return {
      rate: pool.reduce((sum, p) => sum + chosen(p), 0) / owned,
      difficulty:
        ratedOwned > 0
          ? rated.reduce(
              (sum, p) => sum + p.owned * (fixtures!.then.get(p.id) as number),
              0,
            ) / ratedOwned
          : null,
    };
  };

  const round1 = (value: number) => Math.round(value * 10) / 10;

  return {
    ...band,
    players: band.players.map((player) => {
      const difficultyThen = fixtures?.then.get(player.id);
      const difficultyNext = fixtures?.next.get(player.id);
      if (fixtures && difficultyNext === null) {
        return { ...player, projected: 0, projectedStarting: 0 };
      }

      let starts = chosen(player);
      let armband = Math.max((player.intended ?? player.eo) - starts, 0);
      const then = player.chanceAtDeadline ?? 100;
      const now = chances.get(player.id) ?? 100;
      const returning =
        (then < FIT && now > then) ||
        (fixtures !== undefined && difficultyThen === null);

      // The fixture: his own start rate, carried to next week's opponent.
      if (
        typeof difficultyThen === "number" &&
        typeof difficultyNext === "number" &&
        player.owned > 0
      ) {
        const rate = starts / player.owned;
        const moved = shiftForFixture(rate, difficultyThen, difficultyNext);
        armband = rate > 0 ? armband * (moved / rate) : armband;
        starts = player.owned * moved;
      }

      if (now < then) {
        const keep = then > 0 ? now / then : 0;
        starts *= keep;
        armband *= keep;
      } else if (returning) {
        const { rate, difficulty } = comparable(player);
        const carried =
          typeof difficulty === "number" && typeof difficultyNext === "number"
            ? shiftForFixture(rate, difficulty, difficultyNext)
            : rate;
        starts = Math.max(starts, player.owned * carried * (now / 100));
      }

      return {
        ...player,
        projected: round1(starts + armband),
        projectedStarting: round1(starts),
      };
    }),
  };
}

/** The biggest threats (most negative net) and differentials (most positive). */
export function extremes(
  rows: Exposure[],
  limit: number,
): { threats: Exposure[]; differentials: Exposure[] } {
  return {
    threats: rows
      .filter((r) => r.net < 0)
      .sort((a, b) => a.net - b.net)
      .slice(0, limit),
    differentials: rows
      .filter((r) => r.net > 0)
      .sort((a, b) => b.net - a.net)
      .slice(0, limit),
  };
}

/**
 * The template's eleven: the most-started players in the template squad that
 * fit a legal formation, the way an elite manager's own eleven is picked.
 *
 * @returns starters and bench, each as player ids.
 */
export function templateXI(
  squad: number[],
  positions: Map<number, Position>,
  starting: Map<number, number>,
): { starters: number[]; bench: number[] } {
  const byPosition: Record<Position, number[]> = {
    GKP: [],
    DEF: [],
    MID: [],
    FWD: [],
  };
  for (const id of squad) {
    const position = positions.get(id);
    if (position) byPosition[position].push(id);
  }
  const score = (id: number) => starting.get(id) ?? 0;
  for (const ids of Object.values(byPosition))
    ids.sort((a, b) => score(b) - score(a));

  let best: number[] = [];
  let top = -1;
  for (const shape of LEGAL_FORMATIONS) {
    if (
      (Object.keys(shape) as Position[]).some(
        (p) => byPosition[p].length < shape[p],
      )
    )
      continue;
    const ids = (Object.keys(shape) as Position[]).flatMap((p) =>
      byPosition[p].slice(0, shape[p]),
    );
    const total = ids.reduce((sum, id) => sum + score(id), 0);
    if (total > top) {
      top = total;
      best = ids;
    }
  }
  const chosen = new Set(best);
  return { starters: best, bench: squad.filter((id) => !chosen.has(id)) };
}

/** A band's label as it reads mid-sentence: "Top 10k" -> "top 10k band". */
export function bandName(label: string): string {
  return `${label.charAt(0).toLowerCase()}${label.slice(1)} band`;
}
