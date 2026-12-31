import { describe, expect, it } from "vitest";

import { unpack } from "@/lib/packed";
import {
  beforeLastChange,
  boardRows,
  clock,
  inDirection,
  lockedDays,
  matches,
  nextChange,
  percent,
  pricePayload,
  type PriceRow,
  priceStatus,
  purchases,
  sellingPrice,
  sortRows,
  type UpstreamBootstrap,
} from "@/lib/prices";

const NOW = Date.parse("2026-12-31T23:00:00Z");

const row = (over: Partial<PriceRow> = {}): PriceRow => ({
  id: 1,
  web_name: "Wirtz",
  team: "LIV",
  team_code: 14,
  position: "MID",
  status: "a",
  cost: 80,
  cost_start: 5,
  net: 1000,
  progress: 171.5,
  projected: 176.4,
  likelihood: 5,
  locked_until: null,
  calibrating: false,
  ...over,
});

/** Trimmed from the real response on 2026-12-31. */
const element = {
  id: 366,
  web_name: "Wirtz",
  team: 14,
  team_code: 14,
  element_type: 3,
  status: "a",
  removed: false,
  now_cost: 80,
  cost_change_start: 5,
  transfers_in_event: 260354,
  transfers_out_event: 28711,
  price_change_percent: "171.5",
  price_change_projections: [
    { offset: 0, projected_percent: "176.4", likelihood: 5 },
    { offset: 1, projected_percent: "277.9", likelihood: 5 },
  ],
  price_change_locked_until: null,
  price_change_calibrating: false,
};
const bootstrap: UpstreamBootstrap = {
  elements: [element],
  teams: [{ id: 14, short_name: "LIV" }],
  game_config: {
    settings: { price_change_deadlines: ["2027-01-01T00:00:00Z", "2027-01-02T00:00:00Z"] },
    status: { price_change_last_updated: "2026-12-31T22:50:13Z" },
  },
};

describe("pricePayload", () => {
  it("reads FPL's figures, using the projection for the next change", () => {
    const payload = pricePayload(bootstrap, [])!;
    expect(unpack(payload.players)).toEqual([row({ id: 366, net: 231643 })]);
    expect(payload.updated_at).toBe("2026-12-31T22:50:13Z");
    expect(payload.deadlines).toHaveLength(2);
  });

  it("lists changes newest first", () => {
    const change = (changed_at: string) => ({ element: 1, changed_at, cost_before: 80, cost_after: 79 });
    const payload = pricePayload(bootstrap, [change("2026-12-30T00:00:08Z"), change("2026-12-31T00:00:08Z")])!;
    expect(unpack(payload.changes!).map((c) => c.at.slice(0, 10))).toEqual(["2026-12-31", "2026-12-30"]);
  });

  it("keeps the predictions when the change list is missing", () => {
    expect(pricePayload(bootstrap, null)).toMatchObject({ changes: null });
  });

  it("refuses a feed with no progress in it rather than showing zeros", () => {
    const without = { ...element, price_change_percent: undefined };
    expect(pricePayload({ ...bootstrap, elements: [without] }, [])).toBeNull();
    expect(pricePayload({}, [])).toBeNull();
  });

  it("survives a player with no projection, and leaves out removed ones", () => {
    const payload = pricePayload(
      {
        ...bootstrap,
        elements: [
          { ...element, price_change_projections: null },
          { ...element, id: 2, removed: true },
        ],
      },
      [],
    )!;
    expect(unpack(payload.players)).toEqual([expect.objectContaining({ id: 366, projected: 171.5, likelihood: 0 })]);
  });
});

describe("priceStatus", () => {
  it.each([
    [5, "very-rise"],
    [4, "rise"],
    [3, "hold"],
    [0, "hold"],
    [-3, "hold"],
    [-4, "drop"],
    [-5, "very-drop"],
  ])("reads likelihood %i as %s, as the game does", (likelihood, status) => {
    expect(priceStatus(row({ likelihood }), NOW)).toBe(status);
  });

  it("puts a lock before anything else, until it ends", () => {
    const locked = row({ locked_until: "2027-01-03T17:00:06Z" });
    expect(priceStatus(locked, NOW)).toBe("locked");
    expect(lockedDays(locked.locked_until, NOW)).toBe(3);
    expect(priceStatus(locked, Date.parse("2027-01-04T00:00:00Z"))).toBe("very-rise");
  });

  it("says when FPL is still calibrating", () => {
    expect(priceStatus(row({ calibrating: true }), NOW)).toBe("calibrating");
  });
});

describe("filters", () => {
  it("finds an accented name typed without the accent", () => {
    const player = row({ web_name: "Muharemović", team: "LEE", position: "DEF" });
    expect(matches(player, false, "muharemovic", "all")).toBe(true);
    expect(matches(player, false, "lee", "all")).toBe(true);
    expect(matches(player, false, "wirtz", "all")).toBe(false);
  });

  it("narrows to a position or the reader's own players", () => {
    expect(matches(row(), false, "", "MID")).toBe(true);
    expect(matches(row(), false, "", "DEF")).toBe(false);
    expect(matches(row(), false, "", "mine")).toBe(false);
    expect(matches(row(), true, "", "mine")).toBe(true);
  });

  it("splits by the direction of progress", () => {
    expect(inDirection(row(), "rise", NOW)).toBe(true);
    expect(inDirection(row(), "drop", NOW)).toBe(false);
    expect(inDirection(row({ progress: 0 }), "rise", NOW)).toBe(false);
    expect(inDirection(row(), "locked", NOW)).toBe(false);
  });
});

describe("sortRows", () => {
  const rows = boardRows(
    [row({ id: 1, progress: 50 }), row({ id: 2, progress: -126.4, likelihood: -5 }), row({ id: 3, progress: 171.5 })],
    { gameweek: 18, from_start: true, paid: [{ id: 1, cost: 77 }] },
  );
  const ids = (key: Parameters<typeof sortRows>[1]["key"], ascending = false) =>
    sortRows(rows, { key, ascending }).map((r) => r.id);

  it("opens with whoever is closest to a change, either way", () => {
    expect(ids("magnitude")).toEqual([3, 2, 1]);
  });

  it("sorts signed progress both ways", () => {
    expect(ids("progress")).toEqual([3, 1, 2]);
    expect(ids("progress", true)).toEqual([2, 1, 3]);
  });

  it("keeps players the reader does not own at the bottom of the money columns", () => {
    expect(ids("paid")[0]).toBe(1);
    expect(ids("paid", true)[0]).toBe(1);
  });
});

describe("what a manager paid", () => {
  it.each([
    [77, 80, 78], // Wirtz in FPL's own table: half of 0.3 rounds down
    [50, 55, 52], // Muharemović, likewise
    [80, 80, 80],
    [80, 81, 80],
    [80, 76, 76],
  ])("bought at %i, now %i, sells for %i", (paid, cost, sell) => {
    expect(sellingPrice(paid, cost)).toBe(sell);
  });

  const move = (event: number, out: number, into: number, cost: number, time = `2026-10-${10 + event}T10:00:00Z`) => ({
    event,
    element_out: out,
    element_in: into,
    element_in_cost: cost,
    time,
  });

  it("takes the latest purchase, whatever order FPL lists them in", () => {
    const history = [move(5, 9, 1, 82), move(3, 1, 9, 60), move(2, 8, 1, 77)];
    expect(purchases([1, 7], history, [])).toEqual([
      { id: 1, cost: 82 },
      { id: 7, cost: null },
    ]);
  });

  it("ignores a Free Hit week, whose squad reverts", () => {
    expect(purchases([1], [move(2, 8, 1, 77), move(4, 1, 9, 60), move(4, 7, 1, 85)], [4])).toEqual([
      { id: 1, cost: 77 },
    ]);
  });

  it("uses the opening price for a player owned since Gameweek 1", () => {
    const [mine] = boardRows([row()], { gameweek: 18, from_start: true, paid: [{ id: 1, cost: null }] });
    expect(mine).toMatchObject({ mine: true, paid: 75, sell: 77 });
  });

  it("does not guess for a team that joined later", () => {
    const [mine] = boardRows([row()], { gameweek: 18, from_start: false, paid: [{ id: 1, cost: null }] });
    expect(mine).toMatchObject({ mine: true, paid: null, sell: null });
  });
});

describe("the clock", () => {
  const deadlines = ["2027-01-01T00:00:00Z", "2027-01-02T00:00:00Z"];

  it("counts to the next change and rolls onto the one after", () => {
    expect(clock(nextChange(deadlines, NOW)! - NOW)).toBe("01:00:00");
    expect(nextChange(deadlines, Date.parse(deadlines[0]))).toBe(Date.parse(deadlines[1]));
  });

  it("carries an old list forward a day at a time", () => {
    expect(nextChange(deadlines, Date.parse("2027-01-04T06:00:00Z"))).toBe(Date.parse("2027-01-05T00:00:00Z"));
    expect(nextChange([], NOW)).toBeNull();
  });

  it("knows when figures are from before the last change", () => {
    expect(beforeLastChange("2026-12-31T22:50:00Z", deadlines, NOW)).toBe(false);
    expect(beforeLastChange("2026-12-31T22:50:00Z", deadlines, Date.parse("2027-01-01T00:01:00Z"))).toBe(true);
  });
});

it("signs percentages", () => {
  expect([171.5, -126.4, 0].map(percent)).toEqual(["+171.5%", "−126.4%", "0.0%"]);
});
