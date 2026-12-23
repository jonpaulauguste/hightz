"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { PlayerLink } from "@/components/player-link";
import { BookingNote, RollNote } from "@/components/transfer-notes";
import { DIFFERENTIALS, fill, TRANSFERS } from "@/content/copy";
import { bandName, benchmarkBand, type EoBandSummary } from "@/lib/eo";
import {
  type ImportedTeam,
  importTeam,
  planStatus,
  refreshPlan,
} from "@/lib/import-team";
import { type Packed, unpack } from "@/lib/packed";
import {
  EMPTY_WEEK,
  emptyPlan,
  HIT_COST,
  type MoveSet,
  normalisePlan,
  resolve,
  suggestMoves,
  suggestTransfers,
  withTransfer,
} from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import type { Player } from "@/lib/types";
import { type Outlook, rollVerdict, deadlinesInRun, CONGESTED_DEADLINES, NAILED } from "@/lib/transfer-outlook";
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
  players: packed,
  horizon: weeksAhead,
  bands,
  outlook,
}: {
  players: Packed<TransferPlayer>;
  /** Gameweeks the projections cover, next first. */
  horizon: Array<{ id: number; deadline: string }>;
  /** Effective ownership by rank band, for differential suggestions. */
  bands: EoBandSummary[];
  outlook: Outlook;
}) {
  const horizon = useMemo(() => weeksAhead.map((gw) => gw.id), [weeksAhead]);
  const deadlines = deadlinesInRun(weeksAhead.map((gw) => gw.deadline));
  const nailedOnly = deadlines >= CONGESTED_DEADLINES ? NAILED : undefined;
  const players = useMemo(() => unpack(packed) as Player[], [packed]);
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

  const state = useMemo(
    () =>
      team && first !== undefined ? resolve(team.plan, [first], byId)[0] : null,
    [team, first, byId],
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

  // The planner can take a suggestion only if it holds this team, or nothing.
  const planned = stored === null ? emptyPlan() : normalisePlan(stored, byId);
  const status = planStatus(planned, teamId, team.gameweek);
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
          options={[1, 2, 3].map((n) => ({
            key: n,
            text: n === 1 ? "1 move" : `${n} moves`,
          }))}
          value={size}
          onChange={(n) => setSize(n as 1 | 2 | 3)}
        />
        <Toggle
          label={TRANSFERS.over}
          options={[
            ...[1, 3, 5].filter((n) => n < horizon.length),
            horizon.length,
          ].map((n) => ({
            key: n,
            text:
              n === 1
                ? "Next GW"
                : n === horizon.length && n > 5
                  ? `All ${n}`
                  : `${n} GWs`,
          }))}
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
      {differential && benchmark && (
        <p className="mt-2 text-xs text-faint">
          {DIFFERENTIALS.weighted.replace("{band}", bandName(benchmark.label))}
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
                weeks={weeks}
                gainOn={gainOn}
                added={set.moves.every((m) => added.has(`${m.out}-${m.in}`))}
                onAdd={canAdd ? () => addToPlan(set.moves) : null}
              />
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

function Toggle({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ key: number; text: string }>;
  value: number;
  onChange: (key: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="kicker mr-1">{label}</span>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
          className={`px-2.5 py-1 font-mono text-xs border transition-colors ${
            value === option.key
              ? "border-lime text-lime"
              : "border-line-bright text-dim hover:text-chalk"
          }`}
        >
          {option.text}
        </button>
      ))}
    </div>
  );
}

/** Two or three transfers made together, with what they add up to. */
function MoveSetCard({
  set,
  byId,
  outlook,
  weeks,
  gainOn,
  added,
  onAdd,
}: {
  set: MoveSet;
  byId: Map<number, Player>;
  outlook: Outlook;
  weeks: number;
  gainOn: string;
  added: boolean;
  onAdd: (() => void) | null;
}) {
  const span = weeks === 1 ? "next GW" : `${weeks} GWs`;
  return (
    <li className="bg-ink px-4 py-3">
      <ul className="space-y-1.5">
        {set.moves.map((move) => {
          const out = byId.get(move.out);
          const incoming = byId.get(move.in);
          if (!out || !incoming) return null;
          return (
            <li key={`${move.out}-${move.in}`} className="text-sm">
              <span className="text-dim line-through decoration-flare/70">
                {out.web_name}
              </span>
              <span className="mx-1.5 text-faint" aria-hidden>
                →
              </span>
              <span className="sr-only">for</span>
              <PlayerLink id={incoming.id} className="font-semibold">
                {incoming.web_name}
              </PlayerLink>
              <span className="ml-2 font-mono text-2xs text-faint">
                {incoming.team} · £{out.price.toFixed(1)}m → £
                {incoming.price.toFixed(1)}m
              </span>
              <BookingNote player={incoming} outlook={outlook} />
              <BookingNote player={out} outlook={outlook} />
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <div>
          {set.rankGain !== undefined ? (
            <>
              <span className="font-mono text-lg font-bold tabular-nums text-chalk">
                {set.rankGain > 0 ? "+" : ""}
                {set.rankGain.toFixed(1)}
              </span>{" "}
              <span className="text-xs text-faint">{gainOn}</span>
              <div className="text-xs text-faint">
                {set.gain >= 0 ? "+" : ""}
                {set.gain.toFixed(1)} xP over {span}
              </div>
            </>
          ) : (
            <>
              <span className="font-mono text-lg font-bold tabular-nums text-rise">
                +{set.gain.toFixed(1)}
              </span>{" "}
              <span className="text-xs text-faint">xP over {span}</span>
            </>
          )}
          {set.hits > 0 && (
            <div className="text-xs text-flare">
              −{set.hits} in hits: {set.net > 0 ? "+" : ""}
              {set.net.toFixed(1)} after them
            </div>
          )}
          <div className="font-mono text-2xs text-faint">
            £{set.bank.toFixed(1)}m left in the bank
          </div>
        </div>
        {onAdd &&
          (added ? (
            <Link
              href="/planner"
              className="link-rule font-mono text-xs text-lime"
            >
              In your plan
            </Link>
          ) : (
            <button
              type="button"
              onClick={onAdd}
              className="shrink-0 border border-line-bright px-2 py-1 font-mono text-xs text-dim hover:text-chalk"
            >
              Add all to plan
            </button>
          ))}
      </div>
    </li>
  );
}
