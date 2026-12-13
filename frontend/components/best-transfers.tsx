"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { PlayerLink } from "@/components/player-link";
import { DIFFERENTIALS } from "@/content/copy";
import { bandName, benchmarkBand, type EoBandSummary } from "@/lib/eo";
import { type ImportedTeam, importTeam, planStatus, refreshPlan } from "@/lib/import-team";
import { type Packed, unpack } from "@/lib/packed";
import {
  EMPTY_WEEK,
  emptyPlan,
  HIT_COST,
  normalisePlan,
  resolve,
  type Suggestion,
  suggestTransfers,
  withTransfer,
} from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import type { Player } from "@/lib/types";
import { useTeamId } from "@/lib/use-team-id";

/** What a suggestion needs of a player: who, where, the price and the projection. */
export type TransferPlayer = Pick<Player, "id" | "web_name" | "team" | "position" | "price" | "proj">;

type Load =
  | { teamId: string; status: "ok"; team: ImportedTeam }
  | { teamId: string; status: "error"; message: string };

const SHOWN = 3;

/**
 * Your best transfers this week, on My team.
 *
 * The same search the planner runs in its Suggestions tab, done on the squad
 * FPL last confirmed for you: for each player you own, the best affordable,
 * legal replacement, judged on projected points over every gameweek the
 * projection covers. One click puts a suggestion into your plan.
 */
export function BestTransfers({
  players: packed,
  horizon,
  bands,
}: {
  players: Packed<TransferPlayer>;
  /** Gameweek ids the projections cover, next first. */
  horizon: number[];
  /** Effective ownership by rank band, for differential suggestions. */
  bands: EoBandSummary[];
}) {
  const players = useMemo(() => unpack(packed) as Player[], [packed]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const teamId = useTeamId();
  const [load, setLoad] = useState<Load | null>(null);
  const [differential, setDifferential] = useState(false);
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

  const first = horizon[0];
  const team = load?.status === "ok" && load.teamId === teamId ? load.team : null;

  const state = useMemo(
    () => (team && first !== undefined ? resolve(team.plan, [first], byId)[0] : null),
    [team, first, byId],
  );
  // Differential mode measures against the band above your rank.
  const benchmark = benchmarkBand(team?.plan.rank, bands);
  const suggestions = useMemo(() => {
    if (!state) return [];
    const weight =
      differential && benchmark ? (p: Player) => 1 - (benchmark.eo[p.id] ?? 0) / 100 : undefined;
    return suggestTransfers(state, players, byId, horizon.length, SHOWN, { weight });
  }, [state, players, byId, horizon.length, differential, benchmark]);

  if (teamId === null || first === undefined || load === null || load.teamId !== teamId) return null;
  if (load.status === "error") {
    // My team already shows the entry's own error above; a second copy of
    // it here would only repeat it.
    return null;
  }
  if (!state || !team) return null;

  // The planner can take a suggestion only if it holds this team, or nothing.
  const planned = stored === null ? emptyPlan() : normalisePlan(stored, byId);
  const status = planStatus(planned, teamId, team.gameweek);
  const canAdd = status !== "other";

  function addToPlan(suggestion: Suggestion) {
    if (!team || first === undefined) return;
    const base = status === "current" ? planned : refreshPlan(planned, team.plan, first);
    const key = String(first);
    const week = base.weeks[key] ?? EMPTY_WEEK;
    planStore.set({ ...base, weeks: { ...base.weeks, [key]: withTransfer(week, suggestion.out, suggestion.in) } });
  }

  // Read back from the plan, so it stays true after a reload or an undo in the Planner.
  const added = new Set(
    status === "other" ? [] : (planned.weeks[String(first)]?.transfers ?? []).map((t) => `${t.out}-${t.in}`),
  );
  const free = state.freeTransfers;
  const weeks = horizon.length;

  return (
    <section className="mt-12" aria-labelledby="best-transfers">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="best-transfers" className="kicker">
          Best transfers for Gameweek {first}
        </h2>
        <p className="font-mono text-xs text-faint">
          {free} free {free === 1 ? "transfer" : "transfers"} · £{state.bank.toFixed(1)}m in the bank
        </p>
      </div>
      {benchmark && (
        <div role="group" aria-label={DIFFERENTIALS.kind} className="mt-3 flex flex-wrap items-center gap-1.5">
          {[
            { on: false, text: DIFFERENTIALS.safe },
            { on: true, text: DIFFERENTIALS.differential },
          ].map((option) => (
            <button
              key={option.text}
              type="button"
              aria-pressed={differential === option.on}
              onClick={() => setDifferential(option.on)}
              className={`px-2.5 py-1 font-mono text-xs border transition-colors ${
                differential === option.on ? "border-lime text-lime" : "border-line-bright text-dim hover:text-chalk"
              }`}
            >
              {option.text}
            </button>
          ))}
          {differential && (
            <span className="ml-2 text-xs text-faint">
              {DIFFERENTIALS.weighted.replace("{band}", bandName(benchmark.label))}
            </span>
          )}
        </div>
      )}

      {suggestions.length === 0 ? (
        <p className="mt-4 text-sm text-dim max-w-2xl">
          No single transfer adds projected points over the next {weeks} gameweeks. Roll it: you keep the free
          transfer for next week.
        </p>
      ) : (
        <ol className="mt-4 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
          {suggestions.map((suggestion) => {
            const out = byId.get(suggestion.out);
            const incoming = byId.get(suggestion.in);
            if (!out || !incoming) return null;
            const hit = suggestion.net < suggestion.gain;
            const key = `${suggestion.out}-${suggestion.in}`;
            return (
              <li key={key} className="bg-ink px-4 py-3">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="text-dim line-through decoration-flare/70">{out.web_name}</span>
                  <span className="text-faint" aria-hidden>
                    →
                  </span>
                  <span className="sr-only">for</span>
                  <PlayerLink id={incoming.id} className="font-semibold">
                    {incoming.web_name}
                  </PlayerLink>
                </div>
                <div className="mt-1 font-mono text-xs text-faint">
                  {incoming.team} · £{out.price.toFixed(1)}m → £{incoming.price.toFixed(1)}m
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-3">
                  <div>
                    {suggestion.rankGain !== undefined && benchmark ? (
                      <>
                        <span className="font-mono text-lg font-bold tabular-nums text-chalk">
                          {suggestion.rankGain > 0 ? "+" : ""}
                          {suggestion.rankGain.toFixed(1)}
                        </span>{" "}
                        <span className="text-xs text-faint">{DIFFERENTIALS.gainOn.replace("{band}", bandName(benchmark.label))}</span>
                        <div className="text-xs text-faint">
                          {suggestion.gain >= 0 ? "+" : ""}
                          {suggestion.gain.toFixed(1)} xP over {weeks} GWs
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="font-mono text-lg font-bold tabular-nums text-lime">
                          +{suggestion.gain.toFixed(1)}
                        </span>{" "}
                        <span className="text-xs text-faint">xP over {weeks} GWs</span>
                      </>
                    )}
                    {hit && (
                      <div className="text-xs text-flare">
                        A −{HIT_COST} hit: {suggestion.net > 0 ? "+" : ""}
                        {suggestion.net.toFixed(1)} after it
                      </div>
                    )}
                  </div>
                  {canAdd &&
                    (added.has(key) ? (
                      <Link href="/planner" className="link-rule font-mono text-xs text-lime">
                        In your plan
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => addToPlan(suggestion)}
                        className="shrink-0 border border-line-bright px-2 py-1 font-mono text-xs text-dim hover:text-chalk"
                      >
                        Add to plan
                      </button>
                    ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-3 text-xs text-faint max-w-2xl leading-relaxed">
        From your Gameweek {team.gameweek} squad: transfers you have made since are not public until the
        deadline.{" "}
        {canAdd ? (
          <>
            Weigh two moves at once, or a chip, in the{" "}
            <Link href="/planner" className="link-rule text-dim hover:text-chalk">
              Planner
            </Link>
            .
          </>
        ) : (
          <>
            Your{" "}
            <Link href="/planner" className="link-rule text-dim hover:text-chalk">
              Planner
            </Link>{" "}
            holds a different team, so these are not added to it.
          </>
        )}
      </p>
    </section>
  );
}
