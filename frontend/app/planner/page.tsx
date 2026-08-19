import type { Metadata } from "next";

import { Planner } from "@/components/planner";
import {
  buildTicker,
  getFixtures,
  getGameweeks,
  getNextGameweek,
  getPlayers,
  getRules,
  getTeams,
} from "@/lib/data";
import type { TickerCell } from "@/lib/types";

export const metadata: Metadata = {
  title: "Planner — Hightz",
  description:
    "Build a Fantasy Premier League squad against the real budget and club limits, and see what it projects to score.",
};

export default function PlannerPage() {
  const teams = getTeams();
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();

  // The five gameweeks the planner reasons about, everywhere.
  const horizon = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, 5);

  const grid = buildTicker(getFixtures(), teams, horizon);

  // Maps do not cross the server/client boundary, so flatten to a plain object
  // keyed by club short name.
  const fixturesByTeam: Record<string, TickerCell[][]> = Object.fromEntries(
    teams.map((team) => [
      team.short_name,
      horizon.map((gw) => grid.get(team.short_name)?.get(gw) ?? []),
    ]),
  );

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Planner</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          The Planner.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          Fifteen players, £100.0m, no more than three from any club — the same rules the
          game gives you. Pick a squad and see what it projects to score.
        </p>
      </header>

      {/* Say what "Proj" is before anyone reads a number as a promise. */}
      <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
        <span className="text-chalk font-semibold">Proj is arithmetic, not a model.</span>{" "}
        It takes last season&apos;s points per game, scales it by whether the player is fit
        and by fixture difficulty, and doubles the captain. It will flatter last
        season&apos;s performers and miss every breakout. The trained model replaces it once
        there are gameweeks to learn from.
      </p>

      <div className="mt-12">
        <Planner
          players={getPlayers()}
          gameweeks={gameweeks}
          rules={getRules()}
          horizon={horizon}
          fixturesByTeam={fixturesByTeam}
        />
      </div>
    </div>
  );
}
