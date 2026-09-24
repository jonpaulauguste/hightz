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

const UK = "Europe/London";

/** "Fri 21 Aug" */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: UK,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** "21 Aug" — for columns too narrow for the weekday. */
export function dayMonth(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: UK, day: "numeric", month: "short" });
}

/** "Friday 21 August" */
export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: UK,
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** "19:00" */
export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone: UK,
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "BST" or "GMT", whichever applies on that date. */
export function ukZoneLabel(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: UK,
    timeZoneName: "short",
  }).formatToParts(new Date(iso));
  return parts.find((p) => p.type === "timeZoneName")?.value ?? "UK";
}
