/**
 * Canned answers for our own /api routes, so browser tests never reach FPL.
 *
 * Shapes match what the components read (lib/live.ts, lib/season.ts,
 * components/connect-team.tsx). Everything is a finished gameweek so nothing
 * on the page starts polling.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { pack, unpack } from "../lib/packed";
import type { PriceChange, PricePayload, PriceRow, Purchases } from "../lib/prices";

export const TEAM_ID = "1234567";
export const TEAM_NAME = "Test Eleven FC";
export const LEAGUE_NAME = "The Test League";
export const H2H_NAME = "The Test Cup";
export const RIVAL_NAME = "Rival Rovers";

const fixtures = [
  { id: 1, teamH: 1, teamA: 2, started: true, finished: true, minutes: 90, scoreH: 2, scoreA: 1 },
];

const score = {
  points: 61,
  gross: 61,
  provisionalBonus: 0,
  benchPoints: 4,
  transferCost: 0,
  played: 11,
  live: 0,
  toPlay: 0,
  captain: null,
};

export const now = {
  updatedAt: "2026-11-19T12:00:00Z",
  currentEvent: null,
  currentEventFinished: true,
  fixtures: [],
  players: {},
};

export const entry = {
  entry: {
    id: Number(TEAM_ID),
    name: TEAM_NAME,
    player_first_name: "Test",
    player_last_name: "Manager",
    summary_overall_points: 640,
    summary_overall_rank: 123456,
    summary_event_points: 61,
    current_event: 10,
    last_deadline_value: 1012,
    last_deadline_bank: 5,
    leagues: {
      classic: [{ id: 314, name: LEAGUE_NAME, league_type: "x", entry_rank: 2, entry_last_rank: 3 }],
      h2h: [{ id: 271, name: H2H_NAME, league_type: "x", entry_rank: 1, entry_last_rank: 1 }],
    },
  },
  history: {
    current: [{ event: 10, points: 61, overall_rank: 123456, event_transfers: 1, points_on_bench: 4, bank: 5 }],
    chips: [],
    past: [{ season_name: "2025/26", total_points: 2301, rank: 98765 }],
  },
};

export const leagueLive = {
  league: { id: 314, name: LEAGUE_NAME },
  gameweek: 10,
  updatedAt: "2026-11-19T12:00:00Z",
  fixtures,
  standings: [
    {
      entry: Number(TEAM_ID),
      entryName: TEAM_NAME,
      playerName: "Test Manager",
      rank: 2,
      lastRank: 3,
      total: 640,
      eventTotal: 61,
      score,
      liveTotal: 640,
      livePosition: 1,
      movement: 1,
    },
  ],
  // More than fifty managers, so the table offers the next page.
  truncated: true,
  unscored: 0,
};

export const h2hLive = {
  league: { id: 271, name: H2H_NAME },
  gameweek: 10,
  updatedAt: "2026-11-19T12:00:00Z",
  fixtures,
  matches: [
    {
      id: 1,
      home: { entry: Number(TEAM_ID), entryName: TEAM_NAME, playerName: "Test Manager", points: 0, score, live: 61 },
      away: { entry: 99, entryName: RIVAL_NAME, playerName: "Rival Manager", points: 0, score: { ...score, points: 48 }, live: 48 },
      counted: false,
      leader: Number(TEAM_ID),
    },
  ],
  standings: [
    {
      entry: Number(TEAM_ID),
      entryName: TEAM_NAME,
      playerName: "Test Manager",
      rank: 2,
      lastRank: 2,
      total: 18,
      won: 6,
      drawn: 0,
      lost: 3,
      pointsFor: 579,
      liveTotal: 21,
      livePointsFor: 640,
      livePosition: 1,
      movement: 1,
      pending: "W",
    },
    {
      entry: 99,
      entryName: RIVAL_NAME,
      playerName: "Rival Manager",
      rank: 1,
      lastRank: 1,
      total: 19,
      won: 6,
      drawn: 1,
      lost: 2,
      pointsFor: 600,
      liveTotal: 19,
      livePointsFor: 648,
      livePosition: 2,
      movement: -1,
      pending: "L",
    },
  ],
  truncated: false,
  unscored: 0,
};

/**
 * A legal fifteen from the real player data: the cheapest players in each
 * position, at most three a club. Cheap enough that there are upgrades to
 * suggest.
 */
function cheapSquad(): number[] {
  const players = JSON.parse(readFileSync(join(process.cwd(), "data", "players.json"), "utf-8")) as Array<{
    id: number;
    position: string;
    team: string;
    price: number;
    status: string;
  }>;
  const shape: Array<[string, number]> = [["GKP", 2], ["DEF", 5], ["MID", 5], ["FWD", 3]];
  const clubs = new Map<string, number>();
  const ids: number[] = [];
  for (const [position, count] of shape) {
    const pool = players
      .filter((p) => p.position === position && p.status === "a")
      .sort((a, b) => a.price - b.price || a.id - b.id);
    let taken = 0;
    for (const p of pool) {
      if (taken === count) break;
      if ((clubs.get(p.team) ?? 0) >= 3) continue;
      clubs.set(p.team, (clubs.get(p.team) ?? 0) + 1);
      ids.push(p.id);
      taken += 1;
    }
  }
  return ids;
}

const squad = cheapSquad();
/** FPL's order: 1-11 start (here GK, 4 DEF, 4 MID, 2 FWD), 12-15 the bench. */
const order = [
  squad[0],
  ...squad.slice(2, 6),
  ...squad.slice(7, 11),
  ...squad.slice(12, 14),
  squad[1],
  squad[6],
  squad[11],
  squad[14],
];

export const picks = {
  active_chip: null,
  entry_history: { bank: 5 },
  picks: order.map((element, i) => ({
    element,
    position: i + 1,
    is_captain: i === 9,
    is_vice_captain: i === 10,
    multiplier: i === 9 ? 2 : i < 11 ? 1 : 0,
  })),
};

/**
 * The same fifteen live: the captain scored, the vice-captain has yet to play,
 * and everyone else played ninety minutes for two points.
 */
export const entryLive = {
  gameweek: 10,
  updatedAt: "2026-11-19T12:00:00Z",
  chip: null,
  score,
  fixtures,
  players: picks.picks.map((pick, i) => {
    const played = i !== 10;
    const captain = i === 9;
    return {
      element: pick.element,
      position: pick.position,
      multiplier: pick.multiplier,
      isCaptain: pick.is_captain,
      isViceCaptain: pick.is_vice_captain,
      minutes: played ? 90 : 0,
      points: played ? (captain ? 9 : 2) : 0,
      provisionalBonus: 0,
      bps: captain ? 40 : 0,
      breakdown: !played
        ? []
        : captain
          ? [
              { stat: "minutes", value: 90, points: 2 },
              { stat: "goals_scored", value: 1, points: 4 },
              { stat: "bonus", value: 3, points: 3 },
            ]
          : [{ stat: "minutes", value: 90, points: 2 }],
      state: played ? "finished" : "upcoming",
    };
  }),
};

/**
 * Ids no real player has. The planner and My team read live prices too, and an
 * invented price must not land on someone in the built data.
 */
const FAKE = 900_000;

const priceRow = (over: Partial<PriceRow> & Pick<PriceRow, "id" | "web_name">): PriceRow => ({
  team: "LIV",
  team_code: 14,
  position: "MID",
  status: "a",
  cost: 80,
  cost_start: 0,
  net: 0,
  progress: 0,
  projected: 0,
  likelihood: 0,
  locked_until: null,
  calibrating: false,
  ...over,
});

/** One player in each price status, with the next change at the coming midnight. */
export function prices(): PricePayload {
  const day = 86_400_000;
  const midnight = (Math.floor(Date.now() / day) + 1) * day;
  return {
    updated_at: new Date().toISOString(),
    deadlines: [new Date(midnight).toISOString(), new Date(midnight + day).toISOString()],
    players: pack<PriceRow>([
      priceRow({ id: FAKE + 1, web_name: "Riser", progress: 171.5, projected: 176.4, likelihood: 5, net: 231643 }),
      priceRow({ id: FAKE + 2, web_name: "Edgár", progress: 94.1, projected: 96.2, likelihood: 4, net: 5000, position: "DEF" }),
      priceRow({ id: FAKE + 3, web_name: "Faller", progress: -126.4, projected: -127.3, likelihood: -5, net: -88435, status: "d" }),
      priceRow({ id: FAKE + 4, web_name: "Slider", progress: -95, projected: -96, likelihood: -4, net: -300 }),
      priceRow({ id: FAKE + 5, web_name: "Steady", progress: 12, projected: 13, likelihood: 1, net: 10 }),
      priceRow({ id: FAKE + 6, web_name: "Shut", locked_until: new Date(Date.now() + 2.5 * day).toISOString() }),
      priceRow({ id: FAKE + 7, web_name: "Newboy", calibrating: true }),
      priceRow({ id: FAKE + 8, web_name: "Departed", status: "u", progress: -99 }),
    ]),
    changes: pack<PriceChange>([
      { id: FAKE + 1, at: "2026-12-31T00:00:08Z", from: 79, to: 80 },
      { id: FAKE + 3, at: "2026-12-30T00:00:08Z", from: 81, to: 80 },
    ]),
  };
}

/** Riser bought at £7.7m, Steady owned since Gameweek 1. */
export const bought: Purchases = {
  gameweek: 10,
  from_start: true,
  paid: [
    { id: FAKE + 1, cost: 77 },
    { id: FAKE + 5, cost: null },
  ],
};

/** The fifteen at their built prices, plus the £0.5m in the bank. */
export const squadValue = (() => {
  const built = JSON.parse(readFileSync(join(process.cwd(), "data", "players.json"), "utf-8")) as Array<{
    id: number;
    price: number;
  }>;
  const total = squad.reduce((sum, id) => sum + built.find((p) => p.id === id)!.price, 0.5);
  return Math.round(total * 10) / 10;
})();

/** The price feed with one of the squad having risen £0.1m overnight. */
export function pricesAfterARise(): PricePayload {
  const price = JSON.parse(readFileSync(join(process.cwd(), "data", "players.json"), "utf-8")).find(
    (p: { id: number }) => p.id === squad[0],
  ).price;
  const payload = prices();
  const rows = unpack(payload.players);
  return {
    ...payload,
    players: pack<PriceRow>([...rows, priceRow({ id: squad[0], web_name: "Risen", cost: Math.round(price * 10) + 1 })]),
  };
}
