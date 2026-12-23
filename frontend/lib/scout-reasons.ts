/**
 * Turning a projection back into an argument.
 *
 * A number on its own is not a recommendation. "Expected 24 points" tells you
 * nothing about whether to trust it, and a scout page whose entire case is a
 * figure it will not explain is asking to be believed rather than read.
 *
 * So every pick carries the two or three facts that actually moved its
 * projection — the same quantities the model used, phrased the way a person
 * would say them. If the reasons look thin, the pick probably is.
 */

import { listRoles } from "./set-pieces";
import type { ScoutPick } from "./types";

/** A team creating this much is worth mentioning. Roughly the top quarter. */
const STRONG_ATTACK = 1.6;

/** Conceding this little is worth mentioning. Roughly the best five defences. */
const STRONG_DEFENCE = 1.1;

/** Below this, a player's place in the side is the story. */
const ROTATION_RISK = 0.6;
const NAILED = 0.85;

/**
 * Matches a club must have played before its rotation is worth describing.
 *
 * Under this, a start probability is mostly last season's minutes wearing a
 * percentage sign, and reporting it as a finding would be overclaiming.
 */
const ENOUGH_MATCHES = 4;

/** Fixture difficulty at or below this counts as a good run. */
const EASY_FIXTURE = 2;

/** Clubs ranked this high for clean-sheet chances over the horizon get it said. */
const CLEAN_SHEET_RANK = 6;

/** Matches before a defensive-contribution record is worth quoting. */
const DEFCON_MATCHES = 3;

export interface Reason {
  /** Short label for the evidence type, used for the marker colour. */
  kind: "attack" | "defence" | "minutes" | "fixtures" | "form" | "warning";
  text: string;
}

/**
 * The case for a pick, strongest evidence first.
 *
 * @param pick The projected player.
 * @returns Between one and four short statements. Never empty — a player with
 *   nothing to say for himself gets the honest version of that.
 */
export function reasons(pick: ScoutPick): Reason[] {
  const out: Reason[] = [];
  const { evidence: e, sources } = pick;

  // Availability first. Everything else is conditional on being on the pitch,
  // which is the finding the whole project is built on.
  //
  // What it must *not* do is state a precise probability it has not earned.
  // Two matches into a season the estimate is mostly last year's minutes, and
  // last year cannot know that a player's competition for the shirt is
  // injured. Printing "only a 38% chance of starting" for a defender who
  // played the full ninety last week reads as a finding; it is a guess with a
  // thin prior. So early on it reports the fact and leaves the judgement to
  // the reader, and only calls something a rotation risk once there is enough
  // of a season to have watched it happen.
  const settled = (e.teamMatches ?? 0) >= ENOUGH_MATCHES;

  if ((e.teamMatches ?? 0) === 0) {
    // Their club has not kicked off. Calling that "has not started yet" reads
    // as a warning about the player, when the only fact available is about
    // the calendar.
    out.push({
      kind: "minutes",
      text: "Club has not played yet — this is last season's form",
    });
  } else if (!settled) {
    out.push(
      e.startedLast
        ? {
            kind: "minutes",
            text: "Started the last match — too early to read much past that",
          }
        : { kind: "warning", text: "Left out of the last match" },
    );
  } else if (e.p60 < ROTATION_RISK) {
    out.push({
      kind: "warning",
      text: `A ${Math.round(e.p60 * 100)}% chance of playing an hour next time — the rest of this assumes he plays`,
    });
  } else if (e.p60 >= NAILED) {
    out.push({ kind: "minutes", text: "As near certain to start as anyone" });
  }

  // For defenders and keepers, the case is defensive first: clean sheets and
  // (for defenders) the defensive-contribution bonus, which together are
  // most of what they score. Attacking returns come after, if at all.
  const defensive = pick.position === "DEF" || pick.position === "GKP";
  if (defensive) out.push(...defensiveReasons(pick));

  // Set pieces are points that do not depend on open play: a penalty can come
  // against anyone. Worth saying for anyone, and first for an attacker.
  const roles = e.setPieces ?? [];
  if (roles.length > 0 && !defensive) {
    out.push({ kind: "attack", text: `On ${listRoles(roles)} — more routes to points` });
  }

  if (e.teamXg !== null && e.teamXg >= STRONG_ATTACK) {
    out.push({
      kind: "attack",
      text: `${pick.team} create ${e.teamXg.toFixed(2)} expected goals a game`,
    });
  }

  // Which way the points are expected to come, so a defender bought for clean
  // sheets is not confused with one bought for his set pieces.
  const attacking = sources.goals + sources.assists;
  if (attacking > sources.cleanSheet && e.xg90 + e.xa90 > 0.3) {
    out.push({
      kind: "attack",
      text: `${(e.xg90 + e.xa90).toFixed(2)} expected goal involvements per 90`,
    });
  } else if (
    !defensive &&
    sources.cleanSheet > 1 &&
    e.teamXgc !== null &&
    e.teamXgc <= STRONG_DEFENCE
  ) {
    out.push({
      kind: "defence",
      text: `${pick.team} concede just ${e.teamXgc.toFixed(2)} expected goals a game`,
    });
  }

  const easy = pick.fixtures.filter((f) => f.difficulty <= EASY_FIXTURE);
  if (easy.length >= 2) {
    out.push({
      kind: "fixtures",
      text: `${easy.length} of the next ${pick.fixtures.length} look kind`,
    });
  }

  const soft = pick.fixtures.filter((f) => f.difficulty >= 4);
  if (soft.length >= pick.fixtures.length - 1 && soft.length > 0) {
    out.push({ kind: "warning", text: "A hard run of fixtures, though" });
  }

  if (e.unbeaten >= 3) {
    out.push({ kind: "form", text: `${pick.team} unbeaten in ${e.unbeaten}` });
  } else if (e.winless >= 3) {
    out.push({
      kind: "warning",
      text: `${pick.team} without a win in ${e.winless}`,
    });
  }

  if (!defensive && sources.defensive >= 2) {
    out.push({
      kind: "defence",
      text: `${e.dc90.toFixed(1)} defensive actions per 90 — in range of the bonus`,
    });
  }

  if (out.length === 0) {
    out.push({
      kind: "minutes",
      text: "Nothing standing out beyond the fixtures",
    });
  }

  return out.slice(0, 4);
}

/**
 * The one reason to print where there is room for one.
 *
 * A warning wins: a reader who sees a single line should not have to open the
 * row to learn it comes with a catch. Otherwise the first thing that sets him
 * apart, since "certain to start" is true of nearly everyone on the shortlist.
 */
export function headlineReason(all: Reason[]): Reason {
  return all.find((r) => r.kind === "warning") ?? all.find((r) => r.kind !== "minutes") ?? all[0];
}

/**
 * A defender's or keeper's case: his defensive record and his club's
 * clean-sheet chances in the fixtures actually coming up.
 *
 * The clean-sheet line uses the Scout's odds for these fixtures, ranked
 * against every club, rather than a season-long goals-against figure: a
 * middling defence with a kind run is a better bet than a good one facing
 * Arsenal and City, and only the fixture-by-fixture number can tell.
 */
function defensiveReasons(pick: ScoutPick): Reason[] {
  const out: Reason[] = [];
  const e = pick.evidence;
  const games = pick.fixtures.length;

  if (e.cleanSheetChance !== undefined && e.cleanSheetRank !== undefined) {
    if (e.cleanSheetRank <= CLEAN_SHEET_RANK) {
      out.push({
        kind: "defence",
        text: `${Math.round(e.cleanSheetChance * 100)}% clean-sheet chance a game over the next ${games} — ${ordinal(e.cleanSheetRank)} best`,
      });
    }
  } else if (e.teamXgc !== null && e.teamXgc <= STRONG_DEFENCE) {
    out.push({
      kind: "defence",
      text: `${pick.team} concede just ${e.teamXgc.toFixed(2)} expected goals a game`,
    });
  }

  if (e.setPieces?.length) {
    out.push({ kind: "attack", text: `On ${listRoles(e.setPieces)} — more routes to points` });
  }

  if (pick.position === "DEF") {
    const matches = e.defconMatches ?? 0;
    const hits = e.defconHits ?? 0;
    if (matches >= DEFCON_MATCHES && hits * 2 >= matches) {
      out.push({
        kind: "defence",
        text: `Hit the defensive bonus in ${hits} of ${matches} — ${e.dc90.toFixed(1)} actions per 90`,
      });
    } else if (pick.sources.defensive >= 2) {
      out.push({
        kind: "defence",
        text: `${e.dc90.toFixed(1)} defensive actions per 90 — in range of the bonus`,
      });
    }
  }

  return out;
}

function ordinal(n: number): string {
  const suffix =
    n % 10 === 1 && n % 100 !== 11
      ? "st"
      : n % 10 === 2 && n % 100 !== 12
        ? "nd"
        : n % 10 === 3 && n % 100 !== 13
          ? "rd"
          : "th";
  return `${n}${suffix}`;
}

/** How much of a pick's projection is attacking returns rather than showing up. */
export function attackingShare(pick: ScoutPick): number {
  const attacking = pick.sources.goals + pick.sources.assists;
  return pick.xp > 0 ? attacking / pick.xp : 0;
}
