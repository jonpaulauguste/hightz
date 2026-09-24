import { describe, expect, it } from "vitest";

import { pointsLines } from "@/lib/live-snapshot";

describe("pointsLines", () => {
  it("adds a double gameweek's matches together and drops lines worth nothing", () => {
    const lines = pointsLines({
      id: 1,
      explain: [
        {
          stats: [
            { identifier: "minutes", points: 2, value: 90 },
            { identifier: "goals_scored", points: 5, value: 1 },
            { identifier: "bps", points: 0, value: 30 },
          ],
        },
        {
          stats: [
            { identifier: "minutes", points: 1, value: 20 },
            { identifier: "yellow_cards", points: -1, value: 1 },
          ],
        },
      ],
    });

    expect(lines).toEqual([
      { stat: "minutes", value: 110, points: 3 },
      { stat: "goals_scored", value: 1, points: 5 },
      { stat: "yellow_cards", value: 1, points: -1 },
    ]);
  });

  it("returns nothing for a player the feed has no detail for", () => {
    expect(pointsLines({ id: 2 })).toEqual([]);
  });
});
