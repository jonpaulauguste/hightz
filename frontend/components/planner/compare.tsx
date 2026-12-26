"use client";

import { useState } from "react";

import { COMPARE_PLANS as COPY, fill } from "@/content/copy";
import { chipsPlanned, comparePlans, type Difference, runTotals, type Version, type WeekComparison } from "@/lib/compare-plans";
import { CHIP_LABELS, type WeekState } from "@/lib/plan";
import type { Player } from "@/lib/types";

const COLUMNS = "grid grid-cols-[3.25rem_1fr_1fr_4.5rem] gap-x-3 px-3 sm:px-4";
const FIGURE = "font-mono font-bold tabular-nums";

const chipNames = (states: WeekState[]) =>
  chipsPlanned(states)
    .map(({ chip, gameweek }) => `${CHIP_LABELS[chip]} GW${gameweek}`)
    .join(", ");

/**
 * Which version of the plan is on the pitch, and the way to the comparison.
 * With only one version, a single button that makes the second.
 */
export function VersionBar({
  active,
  versions,
  comparing,
  onSplit,
  onSwitch,
  onCompare,
  onKeep,
}: {
  active: Version;
  /** Null until there is a second version. */
  versions: Record<Version, WeekState[]> | null;
  comparing: boolean;
  onSplit: () => void;
  onSwitch: (version: Version) => void;
  onCompare: () => void;
  /** Delete the version not on the pitch. */
  onKeep: () => void;
}) {
  const quiet = "border border-line-bright px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:text-chalk";
  if (!versions) {
    return (
      <button type="button" onClick={onSplit} title={COPY.splitDetail} className={quiet}>
        {COPY.split}
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div role="group" aria-label={COPY.versions} className="flex flex-wrap gap-1.5">
        {(["A", "B"] as const).map((version) => {
          const on = !comparing && version === active;
          return (
            <button
              key={version}
              type="button"
              aria-pressed={on}
              onClick={() => onSwitch(version)}
              className={`border px-3 py-1.5 text-xs font-medium transition-colors ${
                on ? "border-lime bg-lime text-ink" : "border-line-bright text-dim hover:text-chalk"
              }`}
            >
              {fill(COPY.version, { version })}
              {chipNames(versions[version]) && <span className="font-normal"> · {chipNames(versions[version])}</span>}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={comparing}
          onClick={onCompare}
          className={`border px-3 py-1.5 text-xs font-medium transition-colors ${
            comparing ? "border-lime bg-lime text-ink" : "border-lime text-lime hover:bg-lime hover:text-ink"
          }`}
        >
          {COPY.compare}
        </button>
      </div>
      <span className="flex-1" />
      <button type="button" onClick={onKeep} className="font-mono text-xs text-faint hover:text-flare">
        {fill(COPY.keep, { version: active })}
      </button>
    </div>
  );
}

/** Who is ahead and by how much, in words short enough for a column. */
function Lead({ a, b }: { a: number; b: number }) {
  const gap = Math.round((a - b) * 10) / 10;
  if (gap === 0) return <span className="text-right font-mono text-xs text-faint">{COPY.level}</span>;
  return (
    <span className={`text-right text-sm text-rise ${FIGURE}`}>
      {gap > 0 ? "A" : "B"} +{Math.abs(gap).toFixed(1)}
    </span>
  );
}

/**
 * Two versions of the plan against each other: totals for a run of gameweeks,
 * then each gameweek with only the players who differ.
 */
export function ComparePlans({
  a,
  b,
  banks,
  byId,
}: {
  a: WeekState[];
  b: WeekState[];
  /** Each version's bank before its first gameweek. */
  banks: Record<Version, number>;
  byId: Map<number, Player>;
}) {
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(a.length - 1);
  const weeks = comparePlans(a, b).slice(from, to + 1);
  const totals = { A: runTotals(a, from, to, banks.A), B: runTotals(b, from, to, banks.B) };
  const gap = Math.round((totals.A.xp - totals.B.xp) * 10) / 10;
  const run = { first: a[from].gameweek, last: a[to].gameweek };
  const span = fill(from === to ? COPY.spanOne : COPY.spanSome, run);
  const verdict =
    gap === 0
      ? fill(COPY.verdictLevel, { span })
      : fill(COPY.verdict, { version: gap > 0 ? "A" : "B", points: Math.abs(gap).toFixed(1), span });
  const firstDifferent = weeks.find((week) => !week.same)?.gameweek;
  const problems = (["A", "B"] as const).flatMap((version) =>
    (version === "A" ? a : b)
      .slice(from, to + 1)
      .flatMap((s) => s.problems.map((problem) => fill(COPY.problem, { version, gameweek: s.gameweek, problem }))),
  );
  const rows: Array<[string, (t: (typeof totals)["A"]) => string]> = [
    [COPY.hits, (t) => (t.hits ? `−${t.hits}` : "0")],
    [COPY.bank, (t) => `£${t.bank.toFixed(1)}m`],
    [COPY.freeTransfers, (t) => String(t.freeTransfers)],
  ];

  return (
    <section aria-label={COPY.title} className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <h2 role="status" className="text-lg font-semibold">
          {verdict}
        </h2>
        <div className="flex items-center gap-2 text-sm text-dim">
          <WeekSelect
            label={COPY.from}
            name={COPY.fromName}
            states={a}
            value={from}
            onChange={(n) => {
              setFrom(n);
              setTo(Math.max(n, to));
            }}
          />
          <WeekSelect
            label={COPY.to}
            name={COPY.toName}
            states={a}
            value={to}
            onChange={(n) => {
              setTo(n);
              setFrom(Math.min(n, from));
            }}
          />
        </div>
      </div>

      {problems.length > 0 && (
        <ul className="space-y-1 border-l-2 border-flare pl-3 text-sm text-dim">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}

      <div className="overflow-hidden rounded-lg border border-line bg-ink-raised">
        <div className={`${COLUMNS} border-b border-line py-2`}>
          <span />
          <span className="kicker">{fill(COPY.version, { version: "A" })}</span>
          <span className="kicker">{fill(COPY.version, { version: "B" })}</span>
          <span className="kicker text-right">{COPY.ahead}</span>
        </div>
        <div className={`${COLUMNS} items-center py-3`}>
          <span className="text-xs text-dim">{COPY.points}</span>
          <span className={`text-2xl ${FIGURE}`}>{totals.A.xp.toFixed(1)}</span>
          <span className={`text-2xl ${FIGURE}`}>{totals.B.xp.toFixed(1)}</span>
          <Lead a={totals.A.xp} b={totals.B.xp} />
        </div>
        {rows.map(([label, show]) => (
          <div key={label} className={`${COLUMNS} items-center py-1 last:pb-3`}>
            <span className="text-xs text-dim">{label}</span>
            <span className="font-mono text-sm tabular-nums">{show(totals.A)}</span>
            <span className="font-mono text-sm tabular-nums">{show(totals.B)}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-faint">{fill(COPY.key, run)}</p>

      <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
        {weeks.map((week) =>
          week.same ? (
            <div key={week.gameweek} className={`${COLUMNS} items-center py-2.5`}>
              <span className="font-mono text-xs text-dim">GW{week.gameweek}</span>
              <span className="font-mono text-sm tabular-nums text-dim">{week.a.xp.toFixed(1)}</span>
              <span className="font-mono text-sm tabular-nums text-dim">{week.b.xp.toFixed(1)}</span>
              <span className="text-right font-mono text-xs text-faint">{COPY.same}</span>
            </div>
          ) : (
            <Week
              key={week.gameweek}
              week={week}
              byId={byId}
              open={week.a.chip !== week.b.chip || week.gameweek === firstDifferent}
            />
          ),
        )}
      </div>
    </section>
  );
}

function WeekSelect({
  label,
  name,
  states,
  value,
  onChange,
}: {
  label: string;
  /** For screen readers, where "to" alone says too little. */
  name: string;
  states: WeekState[];
  value: number;
  onChange: (index: number) => void;
}) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden>{label}</span>
      <select
        aria-label={name}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="select-flat border border-line-bright bg-ink-raised py-1.5 pl-2.5 font-mono text-sm tabular-nums text-chalk focus:border-lime focus:outline-none"
      >
        {states.map((state, index) => (
          <option key={state.gameweek} value={index}>
            GW{state.gameweek}
          </option>
        ))}
      </select>
    </span>
  );
}

function Week({ week, byId, open }: { week: WeekComparison; byId: Map<number, Player>; open: boolean }) {
  return (
    <details open={open}>
      <summary className={`${COLUMNS} cursor-pointer list-none items-start py-2.5 hover:bg-ink-raised [&::-webkit-details-marker]:hidden`}>
        <span className="font-mono text-xs leading-5 text-lime">GW{week.gameweek}</span>
        <WeekFigure state={week.a} />
        <WeekFigure state={week.b} />
        <Lead a={week.a.xp} b={week.b.xp} />
      </summary>
      <div className={`${COLUMNS} pb-3`}>
        <span />
        <Side state={week.a} differences={week.onlyA} byId={byId} />
        <Side state={week.b} differences={week.onlyB} byId={byId} />
      </div>
    </details>
  );
}

function WeekFigure({ state }: { state: WeekState }) {
  return (
    <span className="min-w-0">
      <span className={`block text-sm ${FIGURE}`}>{state.xp.toFixed(1)}</span>
      {state.chip && <span className="block text-2xs text-dim">{CHIP_LABELS[state.chip]}</span>}
      {state.hitPoints > 0 && (
        <span className="block font-mono text-2xs text-flare">{fill(COPY.hit, { points: state.hitPoints })}</span>
      )}
    </span>
  );
}

/** One version's captain, and its players the other version lacks or uses differently. */
function Side({
  state,
  differences,
  byId,
}: {
  state: WeekState;
  differences: Difference[];
  byId: Map<number, Player>;
}) {
  const points = (id: number) => byId.get(id)?.proj?.[state.index] ?? 0;
  const captain = state.squad.captain;
  const times = state.chip === "3xc" ? 3 : 2;
  return (
    <ul className="min-w-0 space-y-1 text-xs">
      {captain !== null && (
        <li className="flex justify-between gap-2 border-b border-line pb-1">
          <span className="min-w-0 truncate">
            <span className="font-mono text-faint">{COPY.captain}</span> {byId.get(captain)?.web_name}
          </span>
          <span className="font-mono tabular-nums text-dim">{(points(captain) * times).toFixed(1)}</span>
        </li>
      )}
      {differences.map(({ id, starts }) => (
        <li key={id} className={`flex justify-between gap-2 ${starts ? "" : "text-faint"}`}>
          <span className="min-w-0 truncate">{byId.get(id)?.web_name}</span>
          <span className={`font-mono tabular-nums ${starts ? "text-dim" : ""}`}>
            {starts || state.chip === "bboost" ? points(id).toFixed(1) : COPY.bench}
          </span>
        </li>
      ))}
    </ul>
  );
}
