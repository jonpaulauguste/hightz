"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { fill, PLANNER } from "@/content/copy";
import { loadEntry } from "@/lib/entry-cache";
import { confirmedGameweek, type EntryResponse, importTeam, planStatus, refreshPlan } from "@/lib/import-team";
import { createLocalStore } from "@/lib/local-store";
import {
  optimiseWeek,
  CHIP_LABELS,
  chipOptions,
  EMPTY_WEEK,
  emptyPlan,
  MAX_FREE_TRANSFERS,
  type MoveSet,
  normalisePlan,
  type Plan,
  resolve,
  suggestMoves,
  suggestTransfers,
  transferRejection,
  type WeekPlan,
  withoutTransfer,
  withTransfer,
} from "@/lib/plan";
import {
  allIds,
  BUDGET,
  cheapestByPosition,
  normalise,
  rejectionReason,
  substitute,
  summarise,
  withoutPlayer,
  withPlayer,
} from "@/lib/squad";
import type { ChipRule, Player, Position, TickerCell } from "@/lib/types";
import { planStore } from "@/lib/plan-store";
import { CONGESTED_DEADLINES, deadlinesInRun, NAILED, type Outlook, rollVerdict } from "@/lib/transfer-outlook";
import { useTeamId } from "@/lib/use-team-id";

import { TeamIdField } from "../team-id-field";

import { Pitch, type Selection } from "./pitch";
import { type PanelContext, PlayerPanel } from "./player-panel";
import { bandName, benchmarkBand, type EoBandSummary } from "@/lib/eo";
import { Timeline } from "./timeline";
import { type Packed, unpack } from "@/lib/packed";

// The previous planner kept one squad under this key. Adopted once as the
// base of a new plan, so nobody loses the team they built.
const legacyStore = createLocalStore<unknown>("hightz.squad.v2", null);

const ASK_FOR_ID = "Enter your FPL team ID — the number in your team's URL on the FPL site.";

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Ownership inside one rank band: player id to percent of managers owning him. */
export interface BandOwnership {
  label: string;
  first: number;
  last: number;
  owned: Record<number, number>;
}

export interface PlannerProps {
  players: Packed<Player>;
  ownership: BandOwnership[];
  /** Effective ownership by rank band, for differential suggestions. */
  eoBands: EoBandSummary[];
  outlook: Outlook;
  horizon: Array<{ id: number; deadline: string }>;
  fixturesByTeam: Record<string, TickerCell[][]>;
  chipRules: ChipRule[];
  teams: string[];
}

export function Planner({ players: packed, ownership, eoBands, outlook, horizon, fixturesByTeam, chipRules, teams }: PlannerProps) {
  const players = useMemo(() => unpack(packed), [packed]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const cheapest = useMemo(() => cheapestByPosition(players), [players]);
  const gameweeks = useMemo(() => horizon.map((h) => h.id), [horizon]);

  const stored = planStore.use();
  const legacy = legacyStore.use();
  const plan: Plan = useMemo(() => {
    if (stored) return normalisePlan(stored, byId);
    if (legacy) {
      const base = normalise(legacy, byId);
      return { ...emptyPlan(), base, bank: round1(BUDGET - summarise(base, byId).cost) };
    }
    return emptyPlan();
  }, [stored, legacy, byId]);

  const states = useMemo(() => resolve(plan, gameweeks, byId), [plan, gameweeks, byId]);
  const [active, setActive] = useState(0);
  const [selection, setSelection] = useState<Selection>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // The week as it was before Optimise or Make all, for one-click undo.
  const [undo, setUndo] = useState<{ gameweek: number; week: WeekPlan } | null>(null);
  const [differential, setDifferential] = useState(false);
  const [size, setSize] = useState<1 | 2 | 3>(1);
  // Null is every gameweek left, however many that is from the one viewed.
  const [over, setOver] = useState<number | null>(null);
  const teamId = useTeamId();

  // A team ID saved anywhere on the site opens the planner on that team.
  // An empty planner is filled; a plan loaded from that team at an earlier
  // gameweek is brought up to date, keeping what was planned for the weeks
  // still to come. A plan built by hand, or from another team, is left alone.
  // The stores are read directly because on the first render they still show
  // the server's empty fallback, and that must never be mistaken for "no plan".
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (teamId === null || autoLoaded.current) return;
    autoLoaded.current = true;

    const storedNow = planStore.read();
    if (storedNow === null && legacyStore.read()) return;
    const current = storedNow === null ? emptyPlan() : normalisePlan(storedNow, byId);

    loadEntry(teamId)
      .then((loaded) => {
        if (!loaded.ok) return;
        const confirmed = confirmedGameweek((loaded.body as EntryResponse).history);
        if (confirmed === null) return;
        const status = planStatus(current, teamId, confirmed);
        if (status === "current" || status === "other") return;
        return importTeam(teamId, byId).then((imported) => {
          // The reader may have started editing while this was in flight.
          if (planStore.read() !== storedNow) return;
          if (status === "empty") {
            planStore.set(imported.plan);
            setNotice(`Loaded ${imported.name} as of Gameweek ${imported.gameweek}.`);
          } else {
            const kept = Object.keys(current.weeks).some((gw) => Number(gw) >= (gameweeks[0] ?? 0));
            planStore.set(refreshPlan(current, imported.plan, gameweeks[0] ?? 0));
            setNotice(
              `Updated ${imported.name} to your Gameweek ${imported.gameweek} squad${kept ? "; your plans for the weeks ahead are kept" : ""}.`,
            );
          }
        });
      })
      .catch(() => {
        // Left for the reader to load by hand, where any error is shown.
      });
  }, [teamId, byId, gameweeks]);

  const state = states[active];
  // The band around the rank the team was loaded at, if there is one.
  const near = plan.rank
    ? (ownership.find((band) => band.first <= plan.rank! && plan.rank! <= band.last) ??
      ownership[ownership.length - 1] ??
      null)
    : null;
  const building = allIds(plan.base).length < 15;
  const key = String(gameweeks[active]);
  const week: WeekPlan = plan.weeks[key] ?? EMPTY_WEEK;

  // Any later change makes the saved undo stale: restoring it would drop that change too.
  const save = (next: Plan) => {
    planStore.set(next);
    setUndo(null);
  };
  const saveWeek = (next: WeekPlan) => save({ ...plan, weeks: { ...plan.weeks, [key]: next } });

  const deadlines = deadlinesInRun(horizon.slice(active).map((gw) => gw.deadline));
  const nailedOnly = deadlines >= CONGESTED_DEADLINES ? NAILED : undefined;

  // Differential suggestions weigh each player by how few of the band
  // above your rank own him.
  const benchmark = benchmarkBand(plan.rank, eoBands);
  const options = useMemo(() => {
    const weight =
      differential && benchmark ? (p: Player) => 1 - (benchmark.eo[p.id] ?? 0) / 100 : undefined;
    return { weight, outlook, nailedOnly };
  }, [differential, benchmark, outlook, nailedOnly]);
  // Counted from the gameweek viewed, so a run too long for what is left becomes all of it.
  const remaining = gameweeks.length - active;
  const weeks = Math.min(over ?? remaining, remaining);
  const end = active + weeks;
  const suggestions = useMemo(
    () => (building || !state ? [] : suggestTransfers(state, players, byId, end, 15, options)),
    [building, state, players, byId, end, options],
  );
  const sets = useMemo(
    () => (building || !state || size === 1 ? [] : suggestMoves(state, players, byId, end, size, options)),
    [building, state, players, byId, end, size, options],
  );
  const verdict = state && !building ? rollVerdict(state, suggestions, deadlines) : null;

  if (!state) return null;

  const selectedPlayer = selection?.kind === "player" ? byId.get(selection.id) : undefined;
  const incoming = new Set(state.transfers.map((t) => t.in));

  // --- What the market is choosing for, and who it will refuse. -------------
  const context: PanelContext = (() => {
    if (building) {
      const slot = selection?.kind === "slot" ? selection : null;
      return {
        position: slot?.position ?? null,
        headline: slot
          ? `Filling a ${slot.position} slot · £${plan.bank.toFixed(1)}m left`
          : null,
        reject: (player) => {
          const target = slot ?? firstEmptySlot(plan, player.position);
          return target
            ? rejectionReason(player, target.position, target.index, plan.base, byId, cheapest)
            : `No ${player.position} slot left`;
        },
      };
    }
    if (selectedPlayer) {
      return {
        position: selectedPlayer.position,
        headline: `Replacing ${selectedPlayer.web_name} · £${round1(state.bank + selectedPlayer.price).toFixed(1)}m to spend`,
        reject: (player) => transferRejection(state, selectedPlayer.id, player, byId),
      };
    }
    return { position: null, headline: null, reject: () => null };
  })();

  // --- Actions. ---------------------------------------------------------------
  function choose(player: Player) {
    setUndo(null);
    const reason = context.reject(player);
    if (reason) {
      setNotice(reason);
      return;
    }
    setNotice(null);

    if (building) {
      const slot = (selection?.kind === "slot" ? selection : null) ?? firstEmptySlot(plan, player.position);
      if (!slot) return;
      const base = withPlayer(plan.base, slot.position, slot.index, player, byId, true);
      save({ ...plan, base, bank: round1(BUDGET - summarise(base, byId).cost) });
      setSelection(null);
      return;
    }
    if (!selectedPlayer) {
      setNotice(PLANNER.selectToReplace);
      return;
    }
    saveWeek(withTransfer(week, selectedPlayer.id, player.id));
    setSelection(null);
  }

  function makeAll(set: MoveSet) {
    saveWeek(set.moves.reduce((w, m) => withTransfer(w, m.out, m.in), week));
    setSelection(null);
    setUndo({ gameweek: state.gameweek, week });
    setNotice(fill(PLANNER.madeAll, { size: set.moves.length, gameweek: state.gameweek }));
    // On a phone the suggestions sit far below the notice, and Undo with it.
    requestAnimationFrame(() => noticeRef.current?.scrollIntoView({ block: "nearest" }));
  }

  function clickPlayer(id: number) {
    setNotice(null);
    setUndo(null);
    if (selection?.kind === "player" && selection.id !== id) {
      // Two substitutes: swap their places in the order they come on.
      const bench = state.squad.bench ?? [];
      const a = bench.indexOf(selection.id);
      const b = bench.indexOf(id);
      if (a !== -1 && b !== -1) {
        const order = [...bench];
        [order[a], order[b]] = [order[b], order[a]];
        saveWeek({ ...week, bench: order });
        setSelection(null);
        return;
      }
      // A second player picked: try a substitution in this week's eleven.
      const swapped =
        substitute(state.squad, selection.id, id, byId) ?? substitute(state.squad, id, selection.id, byId);
      if (swapped) {
        saveWeek({ ...week, starters: swapped.starters, captain: swapped.captain ?? state.squad.captain });
        setSelection(null);
        return;
      }
    }
    setSelection(selection?.kind === "player" && selection.id === id ? null : { kind: "player", id });
  }

  function clickSlot(position: Position, index: number) {
    setNotice(null);
    setSelection({ kind: "slot", position, index });
  }

  function removeFromSquad(id: number) {
    const position = byId.get(id)?.position;
    if (!position) return;
    const index = plan.base.picks[position].indexOf(id);
    const base = withoutPlayer(plan.base, position, index);
    save({ ...plan, base, bank: round1(BUDGET - summarise(base, byId).cost) });
    setSelection(null);
  }

  async function load(id: string) {
    setNotice("Loading your team…");
    try {
      const imported = await importTeam(id, byId);
      save(imported.plan);
      setActive(0);
      setSelection(null);
      setNotice(
        imported.revertedFreeHit
          ? `Loaded ${imported.name}: your Gameweek ${imported.gameweek} Free Hit has reverted, so this is the squad and bank from before it.`
          : `Loaded ${imported.name} as of Gameweek ${imported.gameweek}.`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load that team.");
    }
  }

  const chips = chipOptions(chipRules, plan.usedChips, plan.weeks, state.gameweek);

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_26rem] min-[106.25rem]:grid-cols-[minmax(0,1fr)_32rem]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <TeamIdField
            action="Load my team"
            onLoad={load}
            onInvalid={() => setNotice(ASK_FOR_ID)}
          />
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => {
              saveWeek(EMPTY_WEEK);
              setSelection(null);
            }}
            className="font-mono text-xs text-faint hover:text-chalk"
          >
            Reset GW{state.gameweek}
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Start again? This clears the whole plan.")) {
                save(emptyPlan());
                setSelection(null);
              }
            }}
            className="font-mono text-xs text-faint hover:text-flare"
          >
            Clear plan
          </button>
        </div>

        {notice && (
          <p ref={noticeRef} className="scroll-mt-20 border-l-2 border-lime pl-3 text-sm text-dim">
            {notice}
            {undo && undo.gameweek === state.gameweek && (
              <button
                type="button"
                onClick={() => {
                  saveWeek(undo.week);
                  setUndo(null);
                  setNotice(null);
                }}
                className="ml-3 font-mono text-xs text-lime hover:underline"
              >
                Undo
              </button>
            )}
          </p>
        )}
        {building && <p className="text-sm text-dim max-w-2xl">{PLANNER.building}</p>}

        <Timeline
          states={states}
          deadlines={horizon.map((h) => h.deadline)}
          active={active}
          onSelect={(index) => {
            setActive(index);
            setSelection(null);
          }}
        />

        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
          <Figure label="Bank" value={`£${state.bank.toFixed(1)}m`} tone={state.bank < 0 ? "bad" : undefined} />
          <div className="bg-ink px-3 py-2">
            <div className="kicker">Free transfers</div>
            {active === 0 && !building ? (
              <select
                aria-label="Free transfers this gameweek"
                value={plan.freeTransfers}
                onChange={(e) => save({ ...plan, freeTransfers: Number(e.target.value) })}
                className="select-flat mt-0.5 bg-transparent font-mono text-lg font-bold tabular-nums focus:outline-none"
              >
                {Array.from({ length: MAX_FREE_TRANSFERS + 1 }, (_, n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            ) : (
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums">{state.freeTransfers}</div>
            )}
          </div>
          <Figure
            label="Hits"
            value={state.hitPoints > 0 ? `−${state.hitPoints}` : "0"}
            tone={state.hitPoints > 0 ? "bad" : undefined}
          />
          <Figure label={`GW${state.gameweek} xP`} value={state.xp.toFixed(1)} />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {chips.map((chip) => {
            const on = state.chip === chip.name;
            return (
              <button
                key={chip.name}
                type="button"
                disabled={!chip.available && !on}
                title={chip.reason}
                onClick={() => saveWeek({ ...week, chip: on ? null : chip.name })}
                aria-pressed={on}
                className={`px-3 py-1.5 text-xs font-medium border transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                  on ? "bg-lime text-ink border-lime" : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {CHIP_LABELS[chip.name]}
              </button>
            );
          })}
          <span className="flex-1" />
          {!building && (
            <button
              type="button"
              onClick={() => {
                const next = optimiseWeek(week, state.squad, byId, state.index);
                const before = state.xp;
                saveWeek(next);
                setSelection(null);
                setUndo({ gameweek: state.gameweek, week });
                const after = resolve({ ...plan, weeks: { ...plan.weeks, [key]: next } }, gameweeks, byId)[active]?.xp ?? before;
                const gain = Math.round((after - before) * 10) / 10;
                setNotice(
                  `Optimised GW${state.gameweek}: best eleven, captain, vice-captain and bench order${
                    gain > 0 ? `, +${gain.toFixed(1)} xP` : ", already at its best"
                  }.`,
                );
              }}
              title="Pick the highest-projected legal eleven, captain and vice-captain, and order the bench"
              className="px-3 py-1.5 text-xs font-medium border border-lime text-lime hover:bg-lime hover:text-ink"
            >
              Optimise
            </button>
          )}
        </div>

        <Pitch
          squad={state.squad}
          byId={byId}
          index={state.index}
          fixturesByTeam={fixturesByTeam}
          selection={selection}
          incoming={incoming}
          tripleCaptain={state.chip === "3xc"}
          near={near}
          onPlayer={clickPlayer}
          onSlot={clickSlot}
        />

        {selectedPlayer && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-ink-raised px-3 py-2 text-sm">
            <span className="font-semibold">{selectedPlayer.web_name}</span>
            <span className="font-mono text-xs text-dim">£{selectedPlayer.price.toFixed(1)}m</span>
            <span className="text-faint text-xs">
              {building ? "pick a player to swap with, or" : "choose a replacement from the list, tap a teammate to swap, or"}
            </span>
            {!building && state.squad.starters.includes(selectedPlayer.id) && (
              <button
                type="button"
                onClick={() => {
                  saveWeek({ ...week, captain: selectedPlayer.id });
                  setSelection(null);
                }}
                className="font-mono text-xs border border-line-bright px-2 py-1 text-dim hover:text-chalk"
              >
                Make captain
              </button>
            )}
            {!building &&
              state.squad.starters.includes(selectedPlayer.id) &&
              state.squad.captain !== selectedPlayer.id &&
              state.squad.vice !== selectedPlayer.id && (
                <button
                  type="button"
                  onClick={() => {
                    saveWeek({ ...week, vice: selectedPlayer.id });
                    setSelection(null);
                  }}
                  className="font-mono text-xs border border-line-bright px-2 py-1 text-dim hover:text-chalk"
                >
                  Make vice-captain
                </button>
              )}
            {building && (
              <button
                type="button"
                onClick={() => removeFromSquad(selectedPlayer.id)}
                className="font-mono text-xs border border-line-bright px-2 py-1 text-dim hover:text-flare"
              >
                Remove
              </button>
            )}
          </div>
        )}

        {state.transfers.length > 0 && (
          <div>
            <h2 className="kicker">GW{state.gameweek} transfers</h2>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {state.transfers.map((transfer) => (
                <li
                  key={`${transfer.out}-${transfer.in}`}
                  className="flex items-center gap-2 rounded-md border border-line bg-ink-raised px-2.5 py-1.5 text-sm"
                >
                  <span className="text-dim line-through decoration-flare/70">{byId.get(transfer.out)?.web_name}</span>
                  <span className="text-faint" aria-hidden>
                    →
                  </span>
                  <span className="font-semibold">{byId.get(transfer.in)?.web_name}</span>
                  <button
                    type="button"
                    // Applied transfers are the saved objects themselves, so
                    // their position in the saved list is found by identity.
                    onClick={() => saveWeek(withoutTransfer(week, week.transfers.indexOf(transfer)))}
                    aria-label="Undo this transfer"
                    className="ml-1 text-faint hover:text-flare"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {state.problems.length > 0 && (
          <ul className="space-y-1 border-l-2 border-flare pl-3 text-sm text-dim">
            {state.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}

        <p className="text-xs text-faint max-w-2xl leading-relaxed">{PLANNER.saleValue}</p>
      </div>

      <div className="min-w-0 xl:sticky xl:top-4 xl:self-start">
        <PlayerPanel
          players={players}
          teams={teams}
          index={state.index}
          horizonLength={gameweeks.length}
          fixturesByTeam={fixturesByTeam}
          context={context}
          suggestions={suggestions.slice(0, 5)}
          sets={sets}
          size={size}
          onSize={setSize}
          span={{ weeks, remaining, first: state.gameweek, last: gameweeks[end - 1] }}
          onSpan={(n) => setOver(n === remaining ? null : n)}
          building={building}
          verdict={verdict}
          outlook={outlook}
          differential={differential}
          onDifferential={setDifferential}
          benchmarkLabel={benchmark ? bandName(benchmark.label) : null}
          byId={byId}
          onChoose={choose}
          onApply={(s) => saveWeek(withTransfer(week, s.out, s.in))}
          onApplySet={makeAll}
          onCancel={() => setSelection(null)}
        />
      </div>
    </div>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  const colour = tone === "bad" ? "text-flare" : "text-chalk";
  return (
    <div className="bg-ink px-3 py-2">
      <div className="kicker">{label}</div>
      <div className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${colour}`}>{value}</div>
    </div>
  );
}

/** The first empty slot for a position in the base squad, if any. */
function firstEmptySlot(plan: Plan, position: Position): { position: Position; index: number } | null {
  const index = plan.base.picks[position].findIndex((id) => id === undefined);
  return index >= 0 ? { position, index } : null;
}
