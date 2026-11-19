/**
 * Date and time formatting.
 *
 * Everything is rendered in **UK time**, explicitly, for two reasons:
 *
 * 1. These pages are statically generated. `toLocaleString` without a timeZone
 *    uses the *build machine's* zone — which on GitHub Actions is UTC — so
 *    every visitor would silently get the builder's clock, not their own.
 * 2. Premier League kickoffs and FPL deadlines are quoted in UK time by the
 *    game, the broadcasters and every fan conversation. Localising them to the
 *    reader would be technically correct and practically confusing.
 *
 * The live countdown is the deliberate exception: it is a duration, not a wall
 * clock, so it is identical everywhere and computed client-side.
 */

/*
 * Computed by hand rather than with toLocaleDateString / Intl.
 *
 * Several of these strings are rendered by client components, so React
 * compares the server's output with the browser's when the page hydrates. Intl
 * output comes from each runtime's own copy of the locale data, and those
 * copies differ: a newer Chromium formatted these differently from Node and
 * the News page failed to hydrate. Plain arithmetic is identical everywhere.
 *
 * UK time is GMT, or BST (GMT+1) from 01:00 GMT on the last Sunday in March
 * to 01:00 GMT on the last Sunday in October.
 */

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** 01:00 GMT on the last Sunday of a month, as a UTC timestamp. */
function lastSundayOneAm(year: number, month: number): number {
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  const back = lastDay.getUTCDay();
  return Date.UTC(year, month, lastDay.getUTCDate() - back, 1);
}

function isBst(at: number): boolean {
  const year = new Date(at).getUTCFullYear();
  return at >= lastSundayOneAm(year, 2) && at < lastSundayOneAm(year, 9);
}

/** The wall-clock fields of a moment in UK time. */
function uk(iso: string) {
  const at = Date.parse(iso);
  const bst = isBst(at);
  const local = new Date(at + (bst ? 3_600_000 : 0));
  return {
    weekday: WEEKDAYS[local.getUTCDay()],
    day: local.getUTCDate(),
    month: MONTHS[local.getUTCMonth()],
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    zone: bst ? "BST" : "GMT",
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "Fri 21 Aug" */
export function shortDate(iso: string): string {
  const t = uk(iso);
  return `${t.weekday.slice(0, 3)} ${t.day} ${t.month.slice(0, 3)}`;
}

/** "21 Aug" — for columns too narrow for the weekday. */
export function dayMonth(iso: string): string {
  const t = uk(iso);
  return `${t.day} ${t.month.slice(0, 3)}`;
}

/** "Friday 21 August" */
export function longDate(iso: string): string {
  const t = uk(iso);
  return `${t.weekday} ${t.day} ${t.month}`;
}

/** "19:00" */
export function time(iso: string): string {
  const t = uk(iso);
  return `${pad(t.hour)}:${pad(t.minute)}`;
}

/** "BST" or "GMT", whichever applies on that date. */
export function ukZoneLabel(iso: string): string {
  return uk(iso).zone;
}
