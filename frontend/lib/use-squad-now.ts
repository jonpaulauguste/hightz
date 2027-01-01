"use client";

import { useEffect, useMemo, useState } from "react";

import { type ImportedTeam, importTeam, planStatus, squadPlan } from "./import-team";
import type { HorizonWeek } from "./open-weeks";
import type { Packed } from "./packed";
import { emptyPlan, normalisePlan } from "./plan";
import { planStore } from "./plan-store";
import type { Outlook } from "./transfer-outlook";
import type { Player } from "./types";
import { useOpenWeeks } from "./use-open-weeks";
import { useTeamId } from "./use-team-id";

type Load =
  | { teamId: string; status: "ok"; team: ImportedTeam }
  | { teamId: string; status: "error"; message: string };

/** What a suggestion needs of a player: who, where, the price and the projection. */
export type TransferPlayer = Pick<Player, "id" | "web_name" | "team" | "position" | "price" | "proj">;

/** What a page needs to work out the connected team's squad. */
export interface SquadInput {
  players: Packed<TransferPlayer>;
  /** Gameweeks the projections cover, next first, as of the last export. */
  horizon: HorizonWeek[];
  outlook: Outlook;
}

/**
 * The connected team as it stands: FPL's last confirmed squad, plus whatever
 * the planner holds for the next deadline, at current prices.
 */
export function useSquadNow(built: SquadInput) {
  const { players, horizon: weeksAhead, outlook, roll } = useOpenWeeks(
    built.players as Packed<Player>,
    built.horizon,
    built.outlook,
  );
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const teamId = useTeamId();
  const [load, setLoad] = useState<Load | null>(null);
  const stored = planStore.use();

  useEffect(() => {
    if (teamId === null) return;
    let live = true;
    importTeam(teamId, byId)
      .then((team) => live && setLoad({ teamId, status: "ok", team }))
      .catch(
        (error: unknown) =>
          live &&
          setLoad({
            teamId,
            status: "error",
            message: error instanceof Error ? error.message : "Could not load your squad.",
          }),
      );
    return () => {
      live = false;
    };
  }, [teamId, byId]);

  const current = load?.teamId === teamId ? load : null;
  const team = current?.status === "ok" ? current.team : null;
  const planned = useMemo(
    () => (stored === null ? emptyPlan() : roll(normalisePlan(stored, byId))),
    [stored, byId, roll],
  );
  const status = team && teamId ? planStatus(planned, teamId, team.gameweek) : "empty";
  const first: number | undefined = weeksAhead[0]?.id;
  const plan = useMemo(
    () => (team && first !== undefined ? squadPlan(planned, roll(team.plan), status, first) : null),
    [team, first, planned, status, roll],
  );

  return {
    players,
    byId,
    outlook,
    weeksAhead,
    teamId,
    team,
    failed: current?.status === "error",
    planned,
    status,
    plan,
    first,
  };
}
