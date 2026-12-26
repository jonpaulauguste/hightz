import type { Outlook } from "@/lib/transfer-outlook";
import type { TickerCell } from "@/lib/types";

/** A gameweek and the time its transfers close. */
export interface HorizonWeek {
  id: number;
  deadline: string;
}

/** Everything listed one entry per gameweek of the horizon. */
export interface WeeklyData<P extends { proj?: number[] }> {
  horizon: HorizonWeek[];
  players: P[];
  outlook: Outlook;
  fixturesByTeam: Record<string, TickerCell[][]>;
}

/** How many gameweeks at the start of the horizon can no longer be planned for. */
export function passedWeeks(horizon: HorizonWeek[], now: number): number {
  const open = horizon.findIndex((gw) => Date.parse(gw.deadline) > now);
  return open === -1 ? horizon.length : open;
}

/**
 * Drop the first `passed` gameweeks from everything listed by gameweek at
 * once, so index 0 means the same gameweek in all of them.
 */
export function dropPassed<P extends { proj?: number[] }>(data: WeeklyData<P>, passed: number): WeeklyData<P> {
  if (passed === 0) return data;
  return {
    horizon: data.horizon.slice(passed),
    players: data.players.map((p) => (p.proj ? { ...p, proj: p.proj.slice(passed) } : p)),
    outlook: {
      ...data.outlook,
      bans: Object.fromEntries(
        Object.entries(data.outlook.bans).map(([id, ban]) => [id, { ...ban, chance: ban.chance.slice(passed) }]),
      ),
    },
    fixturesByTeam: Object.fromEntries(
      Object.entries(data.fixturesByTeam).map(([team, weeks]) => [team, weeks.slice(passed)]),
    ),
  };
}
