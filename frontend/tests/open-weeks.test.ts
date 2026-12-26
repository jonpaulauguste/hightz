/**
 * The export says which gameweek is next once a day; the clock says it now.
 * Everything listed by gameweek has to drop the same weeks, or a player's
 * points for one week are read as another's.
 */
import { describe, expect, it } from "vitest";

import { dropPassed, passedWeeks } from "@/lib/open-weeks";
import { emptyPlan, freeTransfersFromHistory, resolve } from "@/lib/plan";

const horizon = [
  { id: 17, deadline: "2026-12-26T11:00:00Z" },
  { id: 18, deadline: "2026-12-29T18:00:00Z" },
  { id: 19, deadline: "2027-01-01T18:30:00Z" },
  { id: 20, deadline: "2027-01-05T18:00:00Z" },
];
const at = (time: string) => Date.parse(time);

describe("passedWeeks", () => {
  it("counts a gameweek from the moment its deadline arrives", () => {
    expect(passedWeeks(horizon, at("2026-12-26T10:59:59Z"))).toBe(0);
    expect(passedWeeks(horizon, at("2026-12-26T11:00:00Z"))).toBe(1);
    expect(passedWeeks(horizon, at("2027-01-01T18:30:00Z"))).toBe(3);
    expect(passedWeeks(horizon, at("2027-06-01T00:00:00Z"))).toBe(4);
    expect(passedWeeks([], at("2027-06-01T00:00:00Z"))).toBe(0);
  });
});

describe("dropPassed", () => {
  const cell = (opponent: string) => [{ opponent, isHome: true, difficulty: 3 }];
  const data = {
    horizon,
    players: [{ id: 1, proj: [1, 2, 3, 4] }, { id: 2 }],
    outlook: { hours: { 1: 6 }, bans: { 1: { yellows: 4, chance: [0, 0.1, 0.2, 0.3] } } },
    fixturesByTeam: { ARS: [cell("LIV"), [], cell("CHE"), cell("EVE")] },
  };

  it("moves the projections, fixtures and ban chances on with the gameweeks", () => {
    expect(dropPassed(data, 1)).toEqual({
      horizon: horizon.slice(1),
      players: [{ id: 1, proj: [2, 3, 4] }, { id: 2 }],
      outlook: { hours: { 1: 6 }, bans: { 1: { yellows: 4, chance: [0.1, 0.2, 0.3] } } },
      fixturesByTeam: { ARS: [[], cell("CHE"), cell("EVE")] },
    });
    expect(data.players[0].proj).toEqual([1, 2, 3, 4]);
  });

  it("leaves everything alone while the first gameweek is open", () => {
    expect(dropPassed(data, 0)).toBe(data);
  });

  it("leaves nothing to plan once every deadline has passed", () => {
    const none = dropPassed(data, 4);
    expect(none.horizon).toEqual([]);
    expect(resolve(emptyPlan(), none.horizon.map((gw) => gw.id), new Map())).toEqual([]);
  });
});

describe("free transfers after a deadline the export has not caught up with", () => {
  // One for Gameweek 17, unused, so two for Gameweek 18.
  const history = [
    { event: 15, event_transfers: 0 },
    { event: 16, event_transfers: 2 },
    { event: 17, event_transfers: 0 },
  ];
  const open = dropPassed(
    { horizon, players: [], outlook: { hours: {}, bans: {} }, fixturesByTeam: {} },
    passedWeeks(horizon, at("2026-12-26T17:00:00Z")),
  ).horizon.map((gw) => gw.id);
  const plan = { ...emptyPlan(), freeTransfers: freeTransfersFromHistory(history, []) };
  const counts = (weeks: typeof plan.weeks) =>
    resolve({ ...plan, weeks }, open, new Map()).map((s) => [s.gameweek, s.freeTransfers]);

  it("belong to the gameweek still open, and roll from there", () => {
    expect(counts({})).toEqual([[18, 2], [19, 3], [20, 4]]);
  });

  it("are three after a Free Hit in Gameweek 19", () => {
    expect(counts({ "19": { transfers: [], chip: "freehit" } })).toEqual([[18, 2], [19, 3], [20, 3]]);
  });
});
