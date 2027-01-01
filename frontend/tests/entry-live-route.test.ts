import { describe, expect, it, vi } from "vitest";

import type { LiveSnapshot } from "@/lib/live";

const snapshot: LiveSnapshot = {
  gameweek: 10,
  updatedAt: "2026-11-19T12:00:00Z",
  fixtures: [{ id: 1, teamH: 1, teamA: 2, started: true, finished: false, minutes: 60, scoreH: 1, scoreA: 0 }],
  players: {
    "7": {
      minutes: 60,
      points: 6,
      bps: 31,
      provisionalBonus: 2,
      breakdown: [{ stat: "goals_scored", value: 1, points: 4 }],
    },
  },
  teams: { "7": 1, "8": 2 },
};

const pick = (element: number, position: number) => ({
  element,
  position,
  multiplier: 1,
  is_captain: false,
  is_vice_captain: false,
});

vi.mock("@/lib/live-snapshot", () => ({ buildSnapshot: async () => snapshot }));
vi.mock("@/lib/fpl-proxy", async (original) => ({
  ...(await original<typeof import("@/lib/fpl-proxy")>()),
  fetchUpstream: async () => Response.json({ picks: [pick(7, 1), pick(8, 2)], active_chip: null }),
}));

describe("GET /api/entry/[id]/live/[gw]", () => {
  it("says where each player's points came from", async () => {
    const { GET } = await import("@/app/api/entry/[id]/live/[gw]/route");
    const response = await GET(new Request("http://test/api/entry/1/live/10"), {
      params: Promise.resolve({ id: "1", gw: "10" }),
    });
    const body = await response.json();

    expect(body.players[0]).toMatchObject({
      element: 7,
      bps: 31,
      breakdown: [{ stat: "goals_scored", value: 1, points: 4 }],
    });
    // Nobody has featured: an empty list, not a missing field.
    expect(body.players[1]).toMatchObject({ element: 8, bps: 0, breakdown: [] });
  });
});
