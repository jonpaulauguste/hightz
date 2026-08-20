/**
 * Provisional bonus points, computed live from BPS.
 *
 * Bonus is the part of a gameweek score that moves while you watch. Every
 * action a player takes feeds the Bonus Points System, and the three highest
 * BPS in each match take 3, 2 and 1 points — but not until the match ends and
 * the game applies them. Until then the official score is missing up to three
 * points per fixture, which is exactly the margin a mini-league is won by.
 *
 * So we rank BPS ourselves and show what the bonus *would* be if the match
 * ended now, then hand over to the real figure the moment it is published.
 *
 * The tie rules are the fiddly part and they are not intuitive:
 *
 *   two players tie for top        both get 3, the next gets 1
 *   three players tie for top      all three get 3, nothing else awarded
 *   one clear top, two tie second  3, then 2 and 2, no 1 awarded
 *   one, one, then two tie third   3, 2, then 1 and 1
 *
 * The pattern underneath is simpler than the list: award by *rank*, not by
 * position in a sorted list, and let a tied group consume as many ranks as it
 * has players.
 */

/** One player's BPS in one fixture, as the fixtures endpoint reports it. */
export interface BpsEntry {
  element: number;
  value: number;
}

/** Points awarded to the first, second and third bonus ranks. */
const BONUS_BY_RANK = [3, 2, 1];

/**
 * Award provisional bonus for a single fixture.
 *
 * @param entries Every player's BPS in this fixture, in any order.
 * @returns Player id to bonus points, containing only players who earned some.
 */
export function bonusForFixture(entries: BpsEntry[]): Map<number, number> {
  const awarded = new Map<number, number>();
  if (entries.length === 0) return awarded;

  // Group by BPS value so a tie is a single group rather than several rows
  // that happen to be equal.
  const byValue = new Map<number, number[]>();
  for (const entry of entries) {
    byValue.set(entry.value, [...(byValue.get(entry.value) ?? []), entry.element]);
  }

  const values = [...byValue.keys()].sort((a, b) => b - a);

  let rank = 0;
  for (const value of values) {
    if (rank >= BONUS_BY_RANK.length) break;

    const players = byValue.get(value) as number[];
    for (const player of players) awarded.set(player, BONUS_BY_RANK[rank]);

    // A group of two occupies two ranks, so the next group drops two places.
    rank += players.length;
  }

  return awarded;
}

/** The subset of a fixture this module needs. */
export interface FixtureStats {
  id: number;
  started: boolean;
  finished: boolean;
  stats?: Array<{ identifier: string; h: BpsEntry[]; a: BpsEntry[] }>;
}

export interface FixtureBonus {
  /** Player id to bonus points not yet included in their live score. */
  provisional: Map<number, number>;
  /** Fixture ids whose bonus is still provisional, for the UI to flag. */
  pending: Set<number>;
}

/**
 * Provisional bonus across every fixture in a gameweek.
 *
 * A fixture whose bonus has already been published is skipped entirely: the
 * live endpoint has folded those points into `total_points` already, and
 * adding our own estimate on top would double-count them.
 *
 * @param fixtures Fixtures for the gameweek, with their live stats.
 * @returns Bonus still to be added, and which fixtures it is still an estimate for.
 */
export function pendingBonus(fixtures: FixtureStats[]): FixtureBonus {
  const provisional = new Map<number, number>();
  const pending = new Set<number>();

  for (const fixture of fixtures) {
    if (!fixture.started) continue;

    const stats = fixture.stats ?? [];
    const published = stats.find((stat) => stat.identifier === "bonus");

    // Once the game publishes bonus for a fixture, that is the answer.
    if (published && [...published.h, ...published.a].length > 0) continue;

    const bps = stats.find((stat) => stat.identifier === "bps");
    if (!bps) continue;

    pending.add(fixture.id);
    for (const [player, points] of bonusForFixture([...bps.h, ...bps.a])) {
      provisional.set(player, points);
    }
  }

  return { provisional, pending };
}
