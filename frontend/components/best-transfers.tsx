"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { MoveSetCard } from "@/components/move-set";
import { PlayerLink } from "@/components/player-link";
import { SIZE_OPTIONS, spanOptions, Toggle } from "@/components/toggle";
import { BookingNote, RollNote } from "@/components/transfer-notes";
import { DIFFERENTIALS, fill, TRANSFERS } from "@/content/copy";
import { bandName, benchmarkBand, type EoBandSummary } from "@/lib/eo";
import {
  EMPTY_WEEK,
  HIT_COST,
  resolve,
  sellPrice,
  suggestMoves,
  suggestTransfers,
  withTransfer,
} from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import type { Player } from "@/lib/types";
import { rollVerdict, deadlinesInRun, CONGESTED_DEADLINES, NAILED } from "@/lib/transfer-outlook";
import { type SquadInput, useSquadNow } from "@/lib/use-squad-now";

const SHOWN = 3;

/**
 * Your best transfers this week, on My team.
 *
 * The same search the planner runs in its Suggestions tab, done on your squad
 * as it stands, moves already planned included: for each player you own, the
 * best affordable, legal replacement, judged on projected points over every
 * gameweek the projection covers. One click puts a suggestion into your plan.
 */
export function BestTransfers({
  bands,
  ...built
}: SquadInput & {
  /** Effective ownership by rank band, for differential suggestions. */
  bands: EoBandSummary[];
}) {
  const { players, byId, outlook, weeksAhead, team, status, plan, first } = useSquadNow(built);
  const horizon = useMemo(() => weeksAhead.map((gw) => gw.id), [weeksAhead]);
  const deadlines = deadlinesInRun(weeksAhead.map((gw) => gw.deadline));
  const nailedOnly = deadlines >= CONGESTED_DEADLINES ? NAILED : undefined;
  const [differential, setDifferential] = useState(false);
  const [size, setSize] = useState<1 | 2 | 3>(1);
  const [over, setOver] = useState(5);
  // Set by a click, so the line it added to takes focus and is read out.
  const justAdded = useRef(false);
  const plannedLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!justAdded.current) return;
    justAdded.current = false;
    plannedLine.current?.focus();
  }, [plan]);

  const state = useMemo(
    () => (plan && first !== undefined ? resolve(plan, [first], byId)[0] : null),
    [plan, first, byId],
  );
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

  // My team already shows why a team would not load; a second copy of it here
  // would only repeat it.
  if (!state || !team || !plan || first === undefined) return null;

  const canAdd = status !== "other";

  function addToPlan(moves: Array<{ out: number; in: number }>) {
    if (!plan) return;
    const key = String(first);
    const week = moves.reduce(
      (w, m) => withTransfer(w, m.out, m.in),
      plan.weeks[key] ?? EMPTY_WEEK,
    );
    justAdded.current = true;
    planStore.set({ ...plan, weeks: { ...plan.weeks, [key]: week } });
  }

  // A wildcard or Free Hit has no transfers to run out of.
  const unlimited = state.chip === "wildcard" || state.chip === "freehit";
  const free = unlimited ? state.freeTransfers : Math.max(0, state.freeTransfers - state.made);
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
          {free} free {free === 1 ? "transfer" : "transfers"}
          {state.made > 0 && " left"} · £{state.bank.toFixed(1)}m in the bank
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

      {state.transfers.length > 0 && (
        <p
          ref={plannedLine}
          role="status"
          tabIndex={-1}
          className="mt-3 max-w-2xl border-l-2 border-lime pl-3 text-sm text-dim"
        >
          {fill(TRANSFERS.planned, { gameweek: first })}{" "}
          <span className="text-chalk">
            {state.transfers
              .map((t) => `${byId.get(t.out)?.web_name} → ${byId.get(t.in)?.web_name}`)
              .join(", ")}
          </span>
          .{" "}
          <Link href="/planner" className="link-rule text-chalk">
            {TRANSFERS.changePlan}
          </Link>
        </p>
      )}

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
                paid={state.paid}
                span={weeks === 1 ? "next GW" : `${weeks} GWs`}
                gainOn={gainOn}
              >
                {canAdd && (
                  <button
                    type="button"
                    onClick={() => addToPlan(set.moves)}
                    className="shrink-0 border border-line-bright px-2 py-1 font-mono text-xs text-dim hover:text-chalk"
                  >
                    Add all to plan
                  </button>
                )}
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
                  {incoming.team} · £{sellPrice(state.paid, out).toFixed(1)}m → £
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
                  {canAdd && (
                    <button
                      type="button"
                      onClick={() => addToPlan([suggestion])}
                      className="shrink-0 border border-line-bright px-2 py-1 font-mono text-xs text-dim hover:text-chalk"
                    >
                      Add to plan
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {!plan.paid && <p className="mt-3 max-w-2xl text-xs text-flare">{TRANSFERS.noSellPrices}</p>}

      <p className="mt-3 text-xs text-faint max-w-2xl leading-relaxed">
        {fill(TRANSFERS.from, { gameweek: team.gameweek })}{" "}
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
