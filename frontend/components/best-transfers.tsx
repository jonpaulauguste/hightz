"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { MoveSetCard } from "@/components/move-set";
import { PlayerLink } from "@/components/player-link";
import { SIZE_OPTIONS, spanOptions, Toggle } from "@/components/toggle";
import { BookingNote, RollNote } from "@/components/transfer-notes";
import { DIFFERENTIALS, fill, TRANSFERS } from "@/content/copy";
import { bandName, benchmarkBand, type EoBandSummary } from "@/lib/eo";
import {
  type ImportedTeam,
  importTeam,
  planStatus,
  refreshPlan,
} from "@/lib/import-team";
import type { Packed } from "@/lib/packed";
import {
  EMPTY_WEEK,
  emptyPlan,
  HIT_COST,
  normalisePlan,
  resolve,
  suggestMoves,
  suggestTransfers,
  withTransfer,
} from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import type { Player } from "@/lib/types";
import { type Outlook, rollVerdict, deadlinesInRun, CONGESTED_DEADLINES, NAILED } from "@/lib/transfer-outlook";
import { useOpenWeeks } from "@/lib/use-open-weeks";
import { useTeamId } from "@/lib/use-team-id";

/** What a suggestion needs of a player: who, where, the price and the projection. */
export type TransferPlayer = Pick<
  Player,
  "id" | "web_name" | "team" | "position" | "price" | "proj"
>;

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
  bands,
  ...built
}: {
  players: Packed<TransferPlayer>;
  /** Gameweeks the projections cover, next first, as of the last export. */
  horizon: Array<{ id: number; deadline: string }>;
  /** Effective ownership by rank band, for differential suggestions. */
  bands: EoBandSummary[];
  outlook: Outlook;
}) {
  const {
    players,
    horizon: weeksAhead,
    outlook,
    roll,
  } = useOpenWeeks(built.players as Packed<Player>, built.horizon, built.outlook);
  const horizon = useMemo(() => weeksAhead.map((gw) => gw.id), [weeksAhead]);
  const deadlines = deadlinesInRun(weeksAhead.map((gw) => gw.deadline));
  const nailedOnly = deadlines >= CONGESTED_DEADLINES ? NAILED : undefined;
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const teamId = useTeamId();
  const [load, setLoad] = useState<Load | null>(null);
  const [differential, setDifferential] = useState(false);
  const [size, setSize] = useState<1 | 2 | 3>(1);
  const [over, setOver] = useState(5);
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
            message:
              error instanceof Error
                ? error.message
                : "Could not load your squad.",
          }),
      );
    return () => {
      live = false;
    };
  }, [teamId, byId]);

  const first = horizon[0];
  const team =
    load?.status === "ok" && load.teamId === teamId ? load.team : null;

  // The planner can take a suggestion only if it holds this team, or nothing.
  const planned = useMemo(
    () => (stored === null ? emptyPlan() : roll(normalisePlan(stored, byId))),
    [stored, byId, roll],
  );
  const status = team && teamId ? planStatus(planned, teamId, team.gameweek) : "empty";

  const state = useMemo(() => {
    if (!team || first === undefined) return null;
    // Until FPL confirms the week just gone, what was planned for it is the
    // best account of the squad there is, and the one a suggestion joins.
    const unconfirmed = status === "current" && team.gameweek < first - 1;
    return resolve({ ...(unconfirmed ? planned : roll(team.plan)), weeks: {} }, [first], byId)[0];
  }, [team, first, byId, status, planned, roll]);
  // Differential mode measures against the band above your rank.
  const benchmark = benchmarkBand(team?.plan.rank, bands);
  // How far ahead to judge: the next gameweek alone, or a run of fixtures.
  const weeks = Math.min(over, horizon.length);
  const weight =
    differential && benchmark
      ? (p: Player) => 1 - (benchmark.eo[p.id] ?? 0) / 100
      : undefined;
  // Every player's best move, so the roll verdict weighs all of them.
  const all = state
    ? suggestTransfers(state, players, byId, weeks, 15, { weight, outlook, nailedOnly })
    : [];
  const suggestions = size === 1 ? all.slice(0, SHOWN) : [];
  const verdict = state ? rollVerdict(state, all, deadlines) : null;
  const sets =
    state && size > 1
      ? suggestMoves(state, players, byId, weeks, size as 2 | 3, { weight, outlook, nailedOnly })
      : [];

  if (
    teamId === null ||
    first === undefined ||
    load === null ||
    load.teamId !== teamId
  )
    return null;
  if (load.status === "error") {
    // My team already shows the entry's own error above; a second copy of
    // it here would only repeat it.
    return null;
  }
  if (!state || !team) return null;

  const canAdd = status !== "other";

  function addToPlan(moves: Array<{ out: number; in: number }>) {
    if (!team || first === undefined) return;
    const base =
      status === "current" ? planned : refreshPlan(planned, team.plan, first);
    const key = String(first);
    const week = moves.reduce(
      (w, m) => withTransfer(w, m.out, m.in),
      base.weeks[key] ?? EMPTY_WEEK,
    );
    planStore.set({ ...base, weeks: { ...base.weeks, [key]: week } });
  }

  // Read back from the plan, so it stays true after a reload or an undo in the Planner.
  const added = new Set(
    status === "other"
      ? []
      : (planned.weeks[String(first)]?.transfers ?? []).map(
          (t) => `${t.out}-${t.in}`,
        ),
  );
  const free = state.freeTransfers;
  const gainOn = benchmark
    ? DIFFERENTIALS.gainOn.replace("{band}", bandName(benchmark.label))
    : "";

  return (
    <section className="mt-12" aria-labelledby="best-transfers">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="best-transfers" className="kicker">
          Best transfers for Gameweek {first}
        </h2>
        <p className="font-mono text-xs text-faint">
          {free} free {free === 1 ? "transfer" : "transfers"} · £
          {state.bank.toFixed(1)}m in the bank
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Toggle
          label={TRANSFERS.moves}
          options={SIZE_OPTIONS}
          value={size}
          onChange={(n) => setSize(n as 1 | 2 | 3)}
        />
        <Toggle
          label={TRANSFERS.over}
          options={spanOptions(horizon.length)}
          value={weeks}
          onChange={setOver}
        />
        {benchmark && (
          <Toggle
            label={DIFFERENTIALS.kind}
            options={[
              { key: 0, text: DIFFERENTIALS.safe },
              { key: 1, text: DIFFERENTIALS.differential },
            ]}
            value={differential ? 1 : 0}
            onChange={(n) => setDifferential(n === 1)}
          />
        )}
      </div>
      <p className="mt-2 text-xs text-faint">
        {TRANSFERS.elevenOnly}
        {differential && benchmark && (
          <> {DIFFERENTIALS.weighted.replace("{band}", bandName(benchmark.label))}</>
        )}
      </p>

      {verdict && <RollNote verdict={verdict} />}

      {size > 1 ? (
        sets.length === 0 ? (
          <p className="mt-4 text-sm text-dim max-w-2xl">
            {fill(TRANSFERS.noSets, {
              size,
              span: weeks === 1 ? "gameweek" : `${weeks} gameweeks`,
            })}
          </p>
        ) : (
          <ol className="mt-4 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
            {sets.map((set) => (
              <MoveSetCard
                key={set.moves.map((m) => `${m.out}-${m.in}`).join()}
                set={set}
                byId={byId}
                outlook={outlook}
                span={weeks === 1 ? "next GW" : `${weeks} GWs`}
                gainOn={gainOn}
              >
                {canAdd &&
                  (set.moves.every((m) => added.has(`${m.out}-${m.in}`)) ? (
                    <Link
                      href="/planner"
                      className="link-rule font-mono text-xs text-lime"
                    >
                      In your plan
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => addToPlan(set.moves)}
                      className="shrink-0 border border-line-bright px-2 py-1 font-mono text-xs text-dim hover:text-chalk"
                    >
                      Add all to plan
                    </button>
                  ))}
              </MoveSetCard>
            ))}
          </ol>
        )
      ) : suggestions.length === 0 ? (
        <p className="mt-4 text-sm text-dim max-w-2xl">
          No single transfer adds projected points over the next{" "}
          {weeks === 1 ? "gameweek" : `${weeks} gameweeks`}. Roll it: you keep
          the free transfer for next week.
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
                  <span className="text-dim line-through decoration-flare/70">
                    {out.web_name}
                  </span>
                  <span className="text-faint" aria-hidden>
                    →
                  </span>
                  <span className="sr-only">for</span>
                  <PlayerLink id={incoming.id} className="font-semibold">
                    {incoming.web_name}
                  </PlayerLink>
                </div>
                <div className="mt-1 font-mono text-xs text-faint">
                  {incoming.team} · £{out.price.toFixed(1)}m → £
                  {incoming.price.toFixed(1)}m
                </div>
                <BookingNote player={incoming} outlook={outlook} />
                <BookingNote player={out} outlook={outlook} />
                <div className="mt-2 flex items-baseline justify-between gap-3">
                  <div>
                    {suggestion.rankGain !== undefined && benchmark ? (
                      <>
                        <span className="font-mono text-lg font-bold tabular-nums text-chalk">
                          {suggestion.rankGain > 0 ? "+" : ""}
                          {suggestion.rankGain.toFixed(1)}
                        </span>{" "}
                        <span className="text-xs text-faint">{gainOn}</span>
                        <div className="text-xs text-faint">
                          {suggestion.gain >= 0 ? "+" : ""}
                          {suggestion.gain.toFixed(1)} xP over {weeks} GWs
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="font-mono text-lg font-bold tabular-nums text-rise">
                          +{suggestion.gain.toFixed(1)}
                        </span>{" "}
                        <span className="text-xs text-faint">
                          xP over {weeks} GWs
                        </span>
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
                      <Link
                        href="/planner"
                        className="link-rule font-mono text-xs text-lime"
                      >
                        In your plan
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => addToPlan([suggestion])}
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
        From your Gameweek {team.gameweek} squad: transfers you have made since
        are not public until the deadline.{" "}
        {canAdd ? (
          <>
            Try a chip, or plan weeks ahead, in the{" "}
            <Link
              href="/planner"
              className="link-rule text-dim hover:text-chalk"
            >
              Planner
            </Link>
            .
          </>
        ) : (
          <>
            Your{" "}
            <Link
              href="/planner"
              className="link-rule text-dim hover:text-chalk"
            >
              Planner
            </Link>{" "}
            holds a different team, so these are not added to it.
          </>
        )}
      </p>
    </section>
  );
}
