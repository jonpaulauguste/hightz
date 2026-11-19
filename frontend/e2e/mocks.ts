/**
 * Canned answers for our own /api routes, so browser tests never reach FPL.
 *
 * Shapes match what the components read (lib/live.ts, lib/season.ts,
 * components/connect-team.tsx). Everything is a finished gameweek so nothing
 * on the page starts polling.
 */

export const TEAM_ID = "1234567";
export const TEAM_NAME = "Test Eleven FC";
export const LEAGUE_NAME = "The Test League";

const fixtures = [
  { id: 1, teamH: 1, teamA: 2, started: true, finished: true, minutes: 90, scoreH: 2, scoreA: 1 },
];

const score = {
  points: 61,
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
    leagues: { classic: [{ id: 314, name: LEAGUE_NAME, league_type: "x", entry_rank: 2, entry_last_rank: 3 }] },
  },
  history: {
    current: [{ event: 10, points: 61, overall_rank: 123456, event_transfers: 1, points_on_bench: 4 }],
    past: [{ season_name: "2025/26", total_points: 2301, rank: 98765 }],
  },
};

export const entryLive = {
  gameweek: 10,
  updatedAt: "2026-11-19T12:00:00Z",
  chip: null,
  score,
  fixtures,
  players: [],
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
  truncated: false,
  unscored: 0,
};
