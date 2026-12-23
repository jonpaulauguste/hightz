/**
 * What a transfer is worth beyond projected points: the value of keeping it,
 * how settled a player is in his side, and who is a booking from a ban.
 *
 * The rates come from 2022-23 to 2026-27 so far (model-log, Experiment 12).
 */

import { HIT_COST, MAX_FREE_TRANSFERS, type Suggestion, type WeekState } from "@/lib/plan";
import type { Fixture, Player, PlayerGameweek } from "@/lib/types";

/** Chance a regular (an hour in each of his last three) plays no part in the next match. */
export const REGULAR_ABSENCE = 0.066;
/** Chance a regular is booked in a match. */
export const BOOKING_RATE = 0.147;
/** Gameweeks this close together count as one run. */
export const RUN_DAYS = 14;
/** Deadlines inside RUN_DAYS that make the run congested; a normal fortnight has two. */
export const CONGESTED_DEADLINES = 3;
/** Recent matches looked at to judge whether a player is nailed. */
export const RECENT = 6;
/**
 * In a congested run, only players with an hour in at least this many of their
 * last RECENT matches are suggested. Five or six of six went on to play an
 * hour next time 82% of the time; four of six, 58%.
 */
export const NAILED = 5;

/** Premier League bans: this many yellows, picked up by this league match of the club's season. */
const BAN_LIMITS = [
  { yellows: 5, through: 19 },
  { yellows: 10, through: 32 },
] as const;

export interface Outlook {
  /** Player id to how many of his last RECENT matches he played an hour in; absent means none. */
  hours: Record<number, number>;
  /** Players one yellow from a ban: the count, and the chance he is banned in each upcoming gameweek. */
  bans: Record<number, { yellows: number; chance: number[] }>;
}

/** How many deadlines fall within two weeks of the first, itself included. */
export function deadlinesInRun(deadlines: string[]): number {
  const first = Date.parse(deadlines[0] ?? "");
  if (Number.isNaN(first)) return 0;
  return deadlines.filter((d) => Date.parse(d) - first < RUN_DAYS * 86_400_000).length;
}

/** Expected transfers beyond the free ones, over the next `deadlines` deadlines. */
function expectedHits(free: number, deadlines: number): number {
  if (deadlines <= 0) return 0;
  const mean = 11 * REGULAR_ABSENCE;
  let chance = Math.exp(-mean);
  let total = 0;
  for (let needed = 0; needed <= 11; needed++) {
    const after = Math.min(MAX_FREE_TRANSFERS, Math.max(0, free - needed) + 1);
    total += chance * (Math.max(0, needed - free) + expectedHits(after, deadlines - 1));
    chance *= mean / (needed + 1);
  }
  return total;
}

/**
 * Points saved, on average, by carrying one more free transfer into next week.
 *
 * Counts the hits it avoids over the rest of the run if every regular who
 * drops out has to be replaced. More deadlines make it worth more; transfers
 * already banked make it worth less; at the cap it is worth nothing.
 */
export function rollValue(freeTransfers: number, deadlines: number): number {
  if (freeTransfers < 1 || freeTransfers >= MAX_FREE_TRANSFERS) return 0;
  const left = deadlines - 1;
  return HIT_COST * (expectedHits(freeTransfers, left) - expectedHits(freeTransfers + 1, left));
}

/** How many of each player's last RECENT matches he played at least an hour in. */
export function recentHours(
  rows: Pick<PlayerGameweek, "player_id" | "kickoff_time" | "minutes">[],
): Outlook["hours"] {
  const byPlayer = new Map<number, typeof rows>();
  for (const row of rows) byPlayer.set(row.player_id, [...(byPlayer.get(row.player_id) ?? []), row]);
  const hours: Outlook["hours"] = {};
  for (const [id, matches] of byPlayer) {
    const count = matches
      .sort((a, b) => (b.kickoff_time ?? "").localeCompare(a.kickoff_time ?? ""))
      .slice(0, RECENT)
      .filter((m) => m.minutes >= 60).length;
    if (count) hours[id] = count;
  }
  return hours;
}

export interface RollVerdict {
  /** Free transfers left to use this week. */
  free: number;
  /** Whether keeping the transfer beats every single move on offer. */
  roll: boolean;
  /** The most points any suggested move adds in this gameweek alone. */
  cost: number;
  /** What the extra free transfer is worth: see rollValue. */
  value: number;
  /** Deadlines in the next fortnight, this one included. */
  deadlines: number;
}

/**
 * Whether to roll. A move made next week instead still earns the rest of its
 * gain, so waiting only gives up what it adds this week. Null when there is
 * no free transfer to roll, or a chip makes transfers free anyway.
 */
export function rollVerdict(state: WeekState, suggestions: Suggestion[], deadlines: number): RollVerdict | null {
  if (state.chip === "wildcard" || state.chip === "freehit") return null;
  const free = state.freeTransfers - state.made;
  if (free < 1) return null;
  const cost = Math.max(0, ...suggestions.map((s) => s.now));
  const value = rollValue(free, deadlines);
  return { free, roll: value > cost, cost, value, deadlines };
}

/** Everyone one yellow from a ban who can still reach it in time. */
export function banOutlook(
  players: Pick<Player, "id" | "team">[],
  rows: Pick<PlayerGameweek, "player_id" | "yellow_cards">[],
  fixtures: Pick<Fixture, "event" | "finished" | "home" | "away" | "kickoff_time">[],
  horizon: number[],
): Outlook["bans"] {
  const yellows = new Map<number, number>();
  for (const row of rows) {
    yellows.set(row.player_id, (yellows.get(row.player_id) ?? 0) + (row.yellow_cards ?? 0));
  }

  // A gameweek past its deadline has its bookings counted, even while FPL has
  // yet to mark the matches finished.
  const played = (f: (typeof fixtures)[number]) =>
    Boolean(f.finished) || (f.event !== null && f.event < (horizon[0] ?? 0));

  const bans: Outlook["bans"] = {};
  for (const player of players) {
    const count = yellows.get(player.id) ?? 0;
    const limit = BAN_LIMITS.find((l) => l.yellows === count + 1);
    if (!limit) continue;

    const club = fixtures.filter((f) => f.home === player.team || f.away === player.team);
    let match = club.filter(played).length;
    const next = club
      .filter((f) => !played(f) && f.event !== null)
      .sort((a, b) => (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? ""));
    if (match >= limit.through) continue;

    // The ban is served in the match after the booking.
    let clean = 1;
    let banned = 0;
    const byWeek = new Map<number, number[]>();
    for (const fixture of next) {
      match += 1;
      byWeek.set(fixture.event!, [...(byWeek.get(fixture.event!) ?? []), banned]);
      banned = match <= limit.through ? clean * BOOKING_RATE : 0;
      clean -= banned;
    }
    bans[player.id] = {
      yellows: count,
      chance: horizon.map((gw) => {
        const weeks = byWeek.get(gw) ?? [];
        return weeks.length ? Number((weeks.reduce((a, b) => a + b, 0) / weeks.length).toFixed(3)) : 0;
      }),
    };
  }
  return bans;
}
