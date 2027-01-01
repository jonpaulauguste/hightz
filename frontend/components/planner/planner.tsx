"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { COMPARE_PLANS, fill, PLANNER, PLAYER_SHEET, TRANSFERS } from "@/content/copy";
import { loadEntry } from "@/lib/entry-cache";
import { confirmedGameweek, type EntryResponse, fetchPaid, importTeam, planStatus, refreshPlan } from "@/lib/import-team";
import { createLocalStore } from "@/lib/local-store";
import {
  armbandUntil,
  optimiseWeek,
  CHIP_LABELS,
  chipOptions,
  EMPTY_WEEK,
  emptyPlan,
  MAX_FREE_TRANSFERS,
  sellPrice,
  type MoveSet,
  normalisePlan,
  type Plan,
  resolve,
  starterToReplace,
  suggestMoves,
  suggestTransfers,
  swapPartners,
  transferRejection,
  type WeekPlan,
  withCaptain,
  withoutTransfer,
  withSwap,
  withTransfer,
  withVice,
} from "@/lib/plan";
import {
  allIds,
  BUDGET,
  cheapestByPosition,
  normalise,
  rejectionReason,
  substitute,
  type Squad,
  summarise,
  withoutPlayer,
  withPlayer,
} from "@/lib/squad";
import type { ChipRule, Player, Position, TickerCell } from "@/lib/types";
import type { Version } from "@/lib/compare-plans";
import { otherPlanStore, planStore } from "@/lib/plan-store";
import { CONGESTED_DEADLINES, deadlinesInRun, NAILED, type Outlook, rollVerdict } from "@/lib/transfer-outlook";
import { useTeamId } from "@/lib/use-team-id";

import { TeamIdField } from "../team-id-field";

import { ComparePlans, VersionBar } from "./compare";
import { Pitch, type Selection } from "./pitch";
import { type PanelContext, type PanelTab, PlayerPanel } from "./player-panel";
import { PlayerSheet } from "./player-sheet";
import { bandName, benchmarkBand, type EoBandSummary } from "@/lib/eo";
import { Timeline } from "./timeline";
import type { Packed } from "@/lib/packed";
import { useOpenWeeks } from "@/lib/use-open-weeks";

// The previous planner kept one squad under this key. Adopted once as the
// base of a new plan, so nobody loses the team they built.
const legacyStore = createLocalStore<unknown>("hightz.squad.v2", null);

const ASK_FOR_ID = "Enter your FPL team ID — the number in your team's URL on the FPL site.";

/**
 * Bring the version not on the pitch up to date with a team just loaded, so
 * the two always start from the same squad. Its planned weeks are kept.
 */
function refreshOther(imported: Plan, byId: Map<number, Player>, firstOpen: number) {
  const other = otherPlanStore.read();
  if (!other) return;
  const plan = normalisePlan(other.plan, byId);
  if (plan.source?.teamId !== imported.source?.teamId) return;
  otherPlanStore.set({ ...other, plan: refreshPlan(plan, imported, firstOpen) });
}

/** Added to a load notice when sales can only be priced at today's figure. */
const priceWarning = (plan: Plan) => (plan.paid ? "" : ` ${TRANSFERS.noSellPrices}`);

/**
 * Give both saved versions of a team's plan their purchase prices, leaving
 * everything else as it is. Quietly does nothing if they cannot be fetched:
 * the next visit tries again.
 */
async function addPaid(teamId: string, byId: Map<number, Player>) {
  const paid = await fetchPaid(teamId);
  if (!paid) return;
  const lacks = (raw: unknown) => {
    const plan = normalisePlan(raw, byId);
    return plan.source?.teamId === teamId && !plan.paid;
  };
  // Read after the wait, so nothing edited meanwhile is lost.
  const stored = planStore.read();
  if (lacks(stored)) planStore.set({ ...(stored as object), paid });
  const other = otherPlanStore.read();
  if (other && lacks(other.plan)) otherPlanStore.set({ ...other, plan: { ...(other.plan as object), paid } });
}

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

export function Planner({ ownership, eoBands, chipRules, teams, ...built }: PlannerProps) {
  const { players, horizon, outlook, fixturesByTeam, roll } = useOpenWeeks(
    built.players,
    built.horizon,
    built.outlook,
    built.fixturesByTeam,
  );
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const cheapest = useMemo(() => cheapestByPosition(players), [players]);
  const gameweeks = useMemo(() => horizon.map((h) => h.id), [horizon]);

  const stored = planStore.use();
  const legacy = legacyStore.use();
  const plan: Plan = useMemo(() => {
    if (stored) return roll(normalisePlan(stored, byId));
    if (legacy) {
      const base = normalise(legacy, byId);
      return roll({ ...emptyPlan(), base, bank: round1(BUDGET - summarise(base, byId).cost) });
    }
    return roll(emptyPlan());
  }, [stored, legacy, byId, roll]);

  const states = useMemo(() => resolve(plan, gameweeks, byId), [plan, gameweeks, byId]);
  // The version not on the pitch, when the reader is weighing up two.
  const storedOther = otherPlanStore.use();
  const other = useMemo(
    () => storedOther && { version: storedOther.version, plan: roll(normalisePlan(storedOther.plan, byId)) },
    [storedOther, byId, roll],
  );
  const otherStates = useMemo(() => other && resolve(other.plan, gameweeks, byId), [other, gameweeks, byId]);
  const version: Version = other?.version === "A" ? "B" : "A";
  const [comparing, setComparing] = useState(false);
  // Kept by gameweek: a place in the list moves when a deadline passes.
  const [viewed, setViewed] = useState<number | null>(null);
  const active = Math.max(0, gameweeks.findIndex((gw) => gw === viewed));
  const setActive = (index: number) => setViewed(gameweeks[index] ?? null);
  const [selection, setSelection] = useState<Selection>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // What a tap on the pitch just did, said beside the pitch.
  const [done, setDone] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>("players");
  const marketRef = useRef<HTMLDivElement>(null);
  const pitchRef = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // The plan as it was before the last change made for you or from a player's
  // sheet, for one-click undo. `notice` is the message it belongs beside, if
  // that is the one at the top of the page rather than the one by the pitch.
  const [undo, setUndo] = useState<{ gameweek: number; plan: Plan; notice?: string } | null>(null);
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
  // `gameweeks` needs no such care: the saved ID and the clock arrive together,
  // so by the time there is a team the gameweeks gone by have been dropped.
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
        // A plan saved before purchase prices were kept: fetch just those.
        if (status === "current" && !current.paid) return addPaid(teamId, byId);
        if (status === "current" || status === "other") return;
        return importTeam(teamId, byId).then((imported) => {
          // The reader may have started editing while this was in flight.
          if (planStore.read() !== storedNow) return;
          refreshOther(imported.plan, byId, gameweeks[0] ?? 0);
          if (status === "empty") {
            planStore.set(imported.plan);
            setNotice(`Loaded ${imported.name} as of Gameweek ${imported.gameweek}.${priceWarning(imported.plan)}`);
          } else {
            const kept = Object.keys(current.weeks).some((gw) => Number(gw) >= (gameweeks[0] ?? 0));
            planStore.set(refreshPlan(current, imported.plan, gameweeks[0] ?? 0));
            setNotice(
              `Updated ${imported.name} to your Gameweek ${imported.gameweek} squad${kept ? "; your plans for the weeks ahead are kept" : ""}.${priceWarning(imported.plan)}`,
            );
          }
        });
      })
      .catch(() => {
        // Left for the reader to load by hand, where any error is shown.
      });
  }, [teamId, byId, gameweeks]);

  // Escape backs out of choosing who swaps with or replaces a player. The sheet
  // handles its own.
  const choosing = selection?.kind === "swap" || selection?.kind === "drag";
  useEffect(() => {
    if (!choosing) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelection(null);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [choosing]);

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
    setDone(null);
  };
  const planWith = (next: WeekPlan): Plan => ({ ...plan, weeks: { ...plan.weeks, [key]: next } });
  const saveWeek = (next: WeekPlan) => save(planWith(next));
  // The plan with its squad changed while that is still being built. Weekly
  // elevens go: they name players for a squad that was not finished.
  const planFrom = (base: Squad): Plan => ({
    ...plan,
    base,
    bank: round1(BUDGET - summarise(base, byId).cost),
    weeks: Object.fromEntries(Object.entries(plan.weeks).map(([gw, w]) => [gw, { ...w, starters: undefined }])),
  });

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

  const selectedPlayer =
    selection && selection.kind !== "slot" && allIds(state.squad).includes(selection.id)
      ? byId.get(selection.id)
      : undefined;
  const mode = selectedPlayer ? selection!.kind : null;
  // A highlighted player can be swapped on the pitch or replaced from the
  // market, whichever is tapped. Not while dragging, which never reaches the
  // market: locking the list then would only make it flicker.
  const selling = mode === "swap" ? selectedPlayer : undefined;
  const swappable =
    choosing && selectedPlayer ? swapPartners(state.squad, selectedPlayer.id, byId) : null;
  const incoming = new Set(state.transfers.map((t) => t.in));
  const owned = new Set(allIds(state.squad));
  const undoInNotice = !done && !!undo?.notice && undo.notice === notice && undo.gameweek === state.gameweek;

  // --- What the market is choosing for, and who it will refuse. -------------
  const context: PanelContext = (() => {
    if (building) {
      if (selling) {
        const at = plan.base.picks[selling.position].indexOf(selling.id);
        const others = summarise(withoutPlayer(plan.base, selling.position, at), byId).cost;
        return {
          position: selling.position,
          headline: `Replacing ${selling.web_name} · £${round1(BUDGET - others).toFixed(1)}m left`,
          reject: (player) =>
            player.id === selling.id
              ? "Already in your squad"
              : rejectionReason(player, selling.position, at, plan.base, byId, cheapest),
        };
      }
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
    if (selling) {
      return {
        position: selling.position,
        headline: `Replacing ${selling.web_name} · £${round1(state.bank + sellPrice(state.paid, selling)).toFixed(1)}m to spend`,
        reject: (player) => transferRejection(state, selling.id, player, byId),
      };
    }
    return { position: null, headline: null, reject: () => null };
  })();

  // --- Actions. ---------------------------------------------------------------
  function choose(player: Player) {
    const reason = context.reject(player) ?? (building || selling ? null : PLANNER.selectToReplace);
    if (reason) {
      // Nothing changed, so Undo stays. Where it sits in the notice, that stays too.
      if (!undoInNotice) setNotice(reason);
      return;
    }
    setNotice(null);

    if (building && !selling) {
      const slot = (selection?.kind === "slot" ? selection : null) ?? firstEmptySlot(plan, player.position);
      if (!slot) return;
      const base = withPlayer(plan.base, slot.position, slot.index, player, byId, true);
      save(planFrom(base));
      setSelection(null);
      return;
    }
    if (selling) transfer(selling, player);
  }

  /** Save a change made from the pitch, say what it did, offer Undo and go back to the player's card. */
  function commit(next: Plan, message: string, focus: number) {
    save(next);
    setSelection(null);
    setNotice(null);
    setUndo({ gameweek: state.gameweek, plan });
    setDone(message);
    focusCard(focus);
  }

  function focusCard(id: number) {
    requestAnimationFrame(() => {
      const card = pitchRef.current?.querySelector<HTMLElement>(`[data-player="${id}"]`);
      card?.focus({ preventScroll: true });
      // His row, not his card: a card on the move still measures where it left.
      card?.closest("[data-flip]")?.parentElement?.scrollIntoView({ block: "nearest" });
    });
  }

  /** The plan with two players swapped, or null if they cannot be. */
  function swapped(a: number, b: number): Plan | null {
    // A squad still being built has one eleven, not one a week: change that.
    const lineup = building && (substitute(state.squad, a, b, byId) ?? substitute(state.squad, b, a, byId));
    if (lineup) return planFrom({ ...plan.base, starters: lineup.starters });
    const next = withSwap(week, state.squad, a, b, byId);
    return next && planWith(next);
  }

  function transfer(out: Player, incoming: Player) {
    const at = plan.base.picks[out.position].indexOf(out.id);
    const starts = state.squad.starters.includes(out.id);
    commit(
      building
        ? planFrom(withPlayer(plan.base, out.position, at, incoming, byId, starts))
        : planWith(withTransfer(week, out.id, incoming.id)),
      fill(PLANNER.bought, { on: incoming.web_name, off: out.web_name }),
      incoming.id,
    );
  }

  /** Give a player an armband, bringing him on first if he is on the bench. */
  function giveArmband(player: Player, role: "captain" | "vice", triple = false) {
    const off = starterToReplace(state.squad, player.id, byId, state.index);
    const lineup = (off === null ? null : swapped(off, player.id)) ?? plan;
    const before = lineup.weeks[key] ?? EMPTY_WEEK;
    const banded =
      role === "captain" ? withCaptain(before, state.squad, player.id) : withVice(before, state.squad, player.id);
    const next: Plan = {
      ...lineup,
      weeks: { ...lineup.weeks, [key]: triple ? { ...banded, chip: "3xc" } : banded },
    };

    const after = resolve(next, gameweeks, byId);
    const last = armbandUntil(after, active, player.id, role);
    const wording =
      last === active ? PLANNER.armbandOne : last === after.length - 1 ? PLANNER.armbandOn : PLANNER.armbandRun;
    const armband = triple
      ? fill(PLANNER.tripled, { name: player.web_name, gameweek: state.gameweek })
      : fill(wording, {
          name: player.web_name,
          role: PLANNER[role],
          gameweek: state.gameweek,
          last: gameweeks[last],
        });
    const change =
      off === null ? "" : `${fill(PLANNER.swapped, { on: player.web_name, off: byId.get(off)?.web_name ?? "" })} `;
    commit(next, change + armband, player.id);
  }

  function startTransfer(id: number) {
    setNotice(null);
    setDone(null);
    setUndo(null);
    setTab("players");
    setSelection({ kind: "swap", id });
    // Where the list is below the pitch rather than beside it, go to it. To
    // the top of the screen: "nearest" would stop it behind the phone's tab bar.
    requestAnimationFrame(() => {
      const headline = marketRef.current?.querySelector<HTMLElement>("[data-headline]");
      headline?.focus({ preventScroll: true });
      const beside = window.matchMedia("(min-width: 80rem)").matches;
      headline?.scrollIntoView({ block: beside ? "nearest" : "start" });
    });
  }

  // Leaves any notice up: closing it would move the pitch under the pointer.
  function pickUp(id: number, kind: "swap" | "drag") {
    setDone(null);
    setUndo(null);
    setSelection({ kind, id });
  }

  function startSwap(id: number) {
    pickUp(id, "swap");
    focusCard(id);
  }

  function dropCard(id: number, over: number | null) {
    setSelection(null);
    if (over !== null) swapPlayers(id, over);
  }

  function undoLast() {
    if (!undo) return;
    save(undo.plan);
    setUndo(null);
    setNotice(null);
  }

  function makeAll(set: MoveSet) {
    saveWeek(set.moves.reduce((w, m) => withTransfer(w, m.out, m.in), week));
    setSelection(null);
    const text = fill(PLANNER.madeAll, { size: set.moves.length, gameweek: state.gameweek });
    setUndo({ gameweek: state.gameweek, plan, notice: text });
    setNotice(text);
    // On a phone the suggestions sit far below the notice, and Undo with it.
    requestAnimationFrame(() => noticeRef.current?.scrollIntoView({ block: "nearest" }));
  }

  function clickPlayer(id: number) {
    setNotice(null);
    if (mode !== "swap" || !selectedPlayer) {
      setSelection({ kind: "sheet", id });
      return;
    }
    if (id === selectedPlayer.id) {
      setSelection(null);
      return;
    }

    swapPlayers(selectedPlayer.id, id);
  }

  /** Swaps two players and says so, or says why they cannot be. */
  function swapPlayers(id: number, other: number) {
    const names = { name: byId.get(id)?.web_name ?? "", other: byId.get(other)?.web_name ?? "" };
    const next = swapped(id, other);
    if (!next) {
      setDone(fill(PLANNER.swapRefused, names));
      return;
    }
    const starts = (player: number) => state.squad.starters.includes(player);
    commit(
      next,
      starts(id)
        ? fill(PLANNER.swapped, { on: names.other, off: names.name })
        : starts(other)
          ? fill(PLANNER.swapped, { on: names.name, off: names.other })
          : fill(PLANNER.reordered, names),
      starts(id) ? other : id,
    );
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
    save(planFrom(base));
    setSelection(null);
  }

  async function load(id: string) {
    setNotice("Loading your team…");
    try {
      const imported = await importTeam(id, byId);
      save(imported.plan);
      refreshOther(imported.plan, byId, gameweeks[0] ?? 0);
      setActive(0);
      setSelection(null);
      setNotice(
        (imported.revertedFreeHit
          ? `Loaded ${imported.name}: your Gameweek ${imported.gameweek} Free Hit has reverted, so this is the squad and bank from before it.`
          : `Loaded ${imported.name} as of Gameweek ${imported.gameweek}.`) + priceWarning(imported.plan),
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load that team.");
    }
  }

  /** Put the other version on the pitch, or just leave the comparison. */
  function switchTo(next: Version) {
    setComparing(false);
    if (!other || next === version) return;
    const leaving = plan;
    save(other.plan);
    otherPlanStore.set({ version, plan: leaving });
    setSelection(null);
    setNotice(null);
  }

  function split() {
    otherPlanStore.set({ version: "A", plan });
    save(plan);
    setSelection(null);
    setNotice(fill(COMPARE_PLANS.created, { version: "B", other: "A" }));
  }

  function keepOnly() {
    if (!other) return;
    if (!window.confirm(fill(COMPARE_PLANS.keepConfirm, { version, other: other.version }))) return;
    otherPlanStore.clear();
    setComparing(false);
    setNotice(null);
  }

  const versions = otherStates && {
    A: version === "A" ? states : otherStates,
    B: version === "B" ? states : otherStates,
  };
  const versionBar = (versions || !building) && (
    <VersionBar
      active={version}
      versions={versions}
      comparing={comparing}
      onSplit={split}
      onSwitch={switchTo}
      onCompare={() => {
        setSelection(null);
        setComparing(true);
      }}
      onKeep={keepOnly}
    />
  );

  if (comparing && other && versions) {
    return (
      <div className="space-y-4">
        {versionBar}
        <ComparePlans
          a={versions.A}
          b={versions.B}
          banks={{ [version]: plan.bank, [other.version]: other.plan.bank } as Record<Version, number>}
          byId={byId}
        />
      </div>
    );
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
              const question = other
                ? fill(COMPARE_PLANS.clearConfirm, { version })
                : "Start again? This clears the whole plan.";
              if (window.confirm(question)) {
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
            {undoInNotice && (
              <button
                type="button"
                onClick={undoLast}
                className="ml-3 font-mono text-xs text-lime hover:underline"
              >
                Undo
              </button>
            )}
          </p>
        )}
        {building && <p className="text-sm text-dim max-w-2xl">{PLANNER.building}</p>}

        {versionBar}

        <Timeline
          states={states}
          deadlines={horizon.map((h) => h.deadline)}
          active={active}
          onSelect={(index) => {
            setActive(index);
            // Its Undo goes with it, or the next notice would seem to offer it.
            if (done) setUndo(null);
            setDone(null);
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
                onChange={(e) => {
                  const freeTransfers = Number(e.target.value);
                  save({ ...plan, freeTransfers });
                  // A fact about the team, not a choice in the plan: both versions start from it.
                  if (other) otherPlanStore.set({ ...other, plan: { ...other.plan, freeTransfers } });
                }}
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
                const after = resolve({ ...plan, weeks: { ...plan.weeks, [key]: next } }, gameweeks, byId)[active]?.xp ?? before;
                const gain = Math.round((after - before) * 10) / 10;
                const text = `Optimised GW${state.gameweek}: best eleven, captain, vice-captain and bench order${
                  gain > 0 ? `, +${gain.toFixed(1)} xP` : ", already at its best"
                }.`;
                setUndo({ gameweek: state.gameweek, plan, notice: text });
                setNotice(text);
              }}
              title="Pick the highest-projected legal eleven, captain and vice-captain, and order the bench"
              className="px-3 py-1.5 text-xs font-medium border border-lime text-lime hover:bg-lime hover:text-ink"
            >
              Optimise
            </button>
          )}
        </div>

        <div ref={pitchRef} className="space-y-2">
          {/* Always here, so the pitch never jumps when a message replaces the
              hint. While it has something to say it follows the scroll. */}
          <div
            className={`flex min-h-11 items-center gap-3 rounded-md border px-3 text-sm ${
              choosing || done
                ? "sticky top-16 z-20 border-line-bright bg-ink-raised md:top-2"
                : "border-transparent text-dim"
            }`}
          >
            <p role="status" className="min-w-0 flex-1">
              {done ??
                (choosing && selectedPlayer
                  ? fill(selling ? PLANNER.highlightPrompt : PLANNER.swapPrompt, { name: selectedPlayer.web_name })
                  : PLANNER.tapHint)}
            </p>
            {choosing ? (
              <button type="button" onClick={() => setSelection(null)} className="shrink-0 font-semibold text-lime hover:underline">
                Cancel
              </button>
            ) : (
              done &&
              undo && (
                <button type="button" onClick={undoLast} className="shrink-0 font-semibold text-lime hover:underline">
                  Undo
                </button>
              )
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
            swappable={swappable}
            onPlayer={clickPlayer}
            onSwap={(id) => (mode === "swap" ? clickPlayer(id) : startSwap(id))}
            onLift={(id) => pickUp(id, "drag")}
            onDrop={dropCard}
            onSlot={clickSlot}
          />
        </div>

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

      <div ref={marketRef} className="min-w-0 xl:sticky xl:top-4 xl:self-start">
        <PlayerPanel
          tab={tab}
          onTab={setTab}
          players={players}
          teams={teams}
          index={state.index}
          horizonLength={gameweeks.length}
          fixturesByTeam={fixturesByTeam}
          context={context}
          owned={owned}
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
          paid={state.paid}
          onChoose={choose}
          onApply={(s) => saveWeek(withTransfer(week, s.out, s.in))}
          onApplySet={makeAll}
          onCancel={() => setSelection(null)}
        />
      </div>

      {selectedPlayer && mode === "sheet" && (
        <PlayerSheet
          key={selectedPlayer.id}
          player={selectedPlayer}
          players={players}
          byId={byId}
          state={state}
          gameweeks={gameweeks}
          fixtures={fixturesByTeam[selectedPlayer.team] ?? []}
          owned={
            near
              ? {
                  label: PLAYER_SHEET.ownedNear,
                  value: near.owned[selectedPlayer.id] === undefined ? "under 1%" : `${near.owned[selectedPlayer.id].toFixed(0)}%`,
                }
              : { label: PLAYER_SHEET.owned, value: `${selectedPlayer.selected_by_percent.toFixed(1)}%` }
          }
          building={building}
          tripleAvailable={state.chip === null && chips.some((chip) => chip.name === "3xc" && chip.available)}
          suggestion={suggestions.find((s) => s.out === selectedPlayer.id && s.net > 0)}
          span={weeks === 1 ? `in GW${state.gameweek}` : `over ${weeks} gameweeks`}
          onCaptain={(triple) => giveArmband(selectedPlayer, "captain", triple)}
          onVice={() => giveArmband(selectedPlayer, "vice")}
          onSwap={() => startSwap(selectedPlayer.id)}
          onTransfer={() => startTransfer(selectedPlayer.id)}
          onReplace={(s) => {
            const incoming = byId.get(s.in);
            if (incoming) transfer(selectedPlayer, incoming);
          }}
          onUndoTransfer={() => {
            const made = state.transfers.find((t) => t.in === selectedPlayer.id);
            if (!made) return;
            commit(
              planWith(withoutTransfer(week, week.transfers.indexOf(made))),
              fill(PLANNER.returned, { off: byId.get(made.out)?.web_name ?? "", on: selectedPlayer.web_name }),
              made.out,
            );
          }}
          onRemove={() => removeFromSquad(selectedPlayer.id)}
          onDismiss={() => setSelection(null)}
        />
      )}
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
