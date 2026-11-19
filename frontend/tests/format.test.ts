import { describe, expect, it } from "vitest";

import { dayMonth, longDate, shortDate, time, ukZoneLabel } from "@/lib/format";

/*
 * The hand-written UK formatting must say what Node's Intl says (the strings
 * the site has always shown), including either side of every clock change.
 * Sampled every 3h07m across three years, so every hour of the day is hit.
 *
 * One deliberate difference: this Node's locale data abbreviates September as
 * "Sept" while other runtimes say "Sep" — the very disagreement that made a
 * page fail to hydrate. The site always says "Sep".
 */
const sep = (s: string) => s.replace("Sept", "Sep");
const UK = "Europe/London";
const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: UK, ...options });
const F = {
  shortDate: fmt({ weekday: "short", day: "numeric", month: "short" }),
  dayMonth: fmt({ day: "numeric", month: "short" }),
  longDate: fmt({ weekday: "long", day: "numeric", month: "long" }),
  time: fmt({ hour: "2-digit", minute: "2-digit" }),
  zone: fmt({ timeZoneName: "short" }),
};
const intl = {
  shortDate: (d: Date) => F.shortDate.format(d),
  dayMonth: (d: Date) => F.dayMonth.format(d),
  longDate: (d: Date) => F.longDate.format(d),
  time: (d: Date) => F.time.format(d),
  zone: (d: Date) => F.zone.formatToParts(d).find((p) => p.type === "timeZoneName")?.value,
};

describe("UK date formatting without Intl", () => {
  it("matches Intl from 2025 to 2027", () => {
    const start = Date.UTC(2025, 0, 1);
    const end = Date.UTC(2028, 0, 1);
    for (let at = start; at < end; at += 3 * 3_600_000 + 7 * 60_000) {
      const d = new Date(at);
      const iso = d.toISOString();
      expect(shortDate(iso), iso).toBe(sep(intl.shortDate(d)));
      expect(dayMonth(iso), iso).toBe(sep(intl.dayMonth(d)));
      expect(longDate(iso), iso).toBe(intl.longDate(d));
      expect(time(iso), iso).toBe(intl.time(d));
      expect(ukZoneLabel(iso), iso).toBe(intl.zone(d));
    }
  });

  it("switches exactly at 01:00 GMT on the clock-change Sundays", () => {
    expect(time("2026-03-29T00:59:00Z")).toBe("00:59");
    expect(time("2026-03-29T01:00:00Z")).toBe("02:00");
    expect(ukZoneLabel("2026-10-25T00:59:00Z")).toBe("BST");
    expect(ukZoneLabel("2026-10-25T01:00:00Z")).toBe("GMT");
  });
});
