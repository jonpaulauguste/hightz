"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import {
  BUDGET,
  MAX_PER_CLUB,
  SLOTS,
  type Slot,
  type Squad,
  projectedPoints,
  readSquad,
  rejectionReason,
} from "@/lib/squad";
import { createLocalStore } from "@/lib/local-store";
import { useTeamId } from "@/lib/use-team-id";
import type { Gameweek, Player } from "@/lib/types";

// Both persist across visits and stay in the browser — same reasoning as the
// team ID: no accounts, no database, nothing of the reader's to leak.
const squadStore = createLocalStore<Squad>("hightz.squad", {});
const captainStore = createLocalStore<number | null>("hightz.captain", null);

interface Pick {
  element: number;
  position: number;
  is_captain: boolean;
}

export function Planner({ players, gameweeks }: { players: Player[]; gameweeks: Gameweek[] }) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const squad = squadStore.use();
  const captainId = captainStore.use();
  const [activeSlot, setActiveSlot] = useState<Slot | null>(null);
  const [gameweekIndex, setGameweekIndex] = useState(0);
  const [importState, setImportState] = useState<string | null>(null);

  const teamId = useTeamId();

  const state = readSquad(squad, byId);
  const projected = projectedPoints(squad, byId, gameweekIndex, captainId);
  const upcoming = gameweeks.filter((gw) => gw.finished === 0).slice(0, 5);

  function assign(slotId: string, playerId: number) {
    squadStore.set({ ...squad, [slotId]: playerId });
    setActiveSlot(null);
  }

  function clearSlot(slotId: string) {
    const next = { ...squad };
    const removed = next[slotId];
    delete next[slotId];
    squadStore.set(next);
    if (removed === captainId) captainStore.set(null);
  }

  function reset() {
    squadStore.clear();
    captainStore.clear();
    setImportState(null);
  }

  async function importSquad() {
    if (!teamId) return;
    const gameweek = upcoming[0]?.id ?? 1;
    setImportState("Loading your squad…");

    try {
      const response = await fetch(`/api/picks/${teamId}/${gameweek}`);
      const body = await response.json();

      if (!response.ok) {
        setImportState(body.error ?? "Could not load your squad.");
        return;
      }

      // FPL orders picks 1-15: 1-11 are starters, 12-15 the bench, and within
      // that the order already matches positional order. Map them onto our
      // slots by position rather than trusting index alignment.
      const picks = (body.picks ?? []) as Pick[];
      const next: Squad = {};
      const remaining = [...SLOTS];
      let captain: number | null = null;

      for (const pick of picks) {
        const player = byId.get(pick.element);
        if (!player) continue;
        const slotIndex = remaining.findIndex((s) => s.position === player.position);
        if (slotIndex === -1) continue;
        next[remaining[slotIndex].id] = player.id;
        remaining.splice(slotIndex, 1);
        if (pick.is_captain) captain = player.id;
      }

      squadStore.set(next);
      captainStore.set(captain);
      setImportState(`Loaded ${Object.keys(next).length} players from your team.`);
    } catch {
      setImportState("Could not reach the server.");
    }
  }

  return (
    <div className="grid xl:grid-cols-[1fr_minmax(0,26rem)] gap-8 xl:gap-12">
      <div>
        {/* ── Summary bar ─────────────────────────────────────────────── */}
        <div className="rule flex flex-wrap items-baseline gap-x-10 gap-y-4 py-4">
          <Figure label="Picked" value={`${state.filled}/15`} />
          <Figure
            label="Cost"
            value={`£${state.cost.toFixed(1)}m`}
            tone={state.overBudget ? "bad" : undefined}
          />
          <Figure
            label="Bank"
            value={`£${state.bank.toFixed(1)}m`}
            tone={state.bank < 0 ? "bad" : undefined}
          />
          <Figure label="Proj" value={projected.toFixed(1)} tone="good" />

          <div className="ml-auto flex items-center gap-3">
            <span className="kicker">Gameweek</span>
            <div className="flex">
              {upcoming.map((gw, i) => (
                <button
                  key={gw.id}
                  type="button"
                  onClick={() => setGameweekIndex(i)}
                  aria-pressed={gameweekIndex === i}
                  className={`font-mono text-xs px-2 py-1 border -ml-px first:ml-0 transition-colors ${
                    gameweekIndex === i
                      ? "bg-lime text-ink border-lime"
                      : "border-line-bright text-dim hover:text-chalk"
                  }`}
                >
                  {gw.id}
                </button>
              ))}
            </div>
          </div>
        </div>

        {(state.overBudget || state.clubBreaches.length > 0) && (
          <div className="mt-4 border-l-2 border-flare pl-4 text-sm">
            {state.overBudget && (
              <p className="text-chalk">
                Over budget by £{Math.abs(state.bank).toFixed(1)}m. FPL gives you £
                {BUDGET.toFixed(1)}m.
              </p>
            )}
            {state.clubBreaches.length > 0 && (
              <p className="text-chalk">
                More than {MAX_PER_CLUB} players from {state.clubBreaches.join(", ")}.
              </p>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-4">
          {teamId && (
            <button type="button" onClick={importSquad} className="link-rule text-sm text-dim">
              Load my FPL squad <span aria-hidden>→</span>
            </button>
          )}
          {state.filled > 0 && (
            <button
              type="button"
              onClick={reset}
              className="link-rule text-sm text-faint hover:text-flare"
            >
              Clear
            </button>
          )}
          {importState && <span className="font-mono text-xs text-faint">{importState}</span>}
        </div>

        <Pitch
          squad={squad}
          byId={byId}
          captainId={captainId}
          gameweekIndex={gameweekIndex}
          onPick={setActiveSlot}
          onClear={clearSlot}
          onCaptain={(id) => captainStore.set(id)}
        />
      </div>

      <PickerPanel
        slot={activeSlot}
        players={players}
        squad={squad}
        byId={byId}
        gameweekIndex={gameweekIndex}
        onAssign={assign}
        onClose={() => setActiveSlot(null)}
      />
    </div>
  );
}

function Figure({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "good" | "bad";
}) {
  const colour = tone === "bad" ? "text-flare" : tone === "good" ? "text-lime" : "text-chalk";
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${colour}`}>{value}</div>
    </div>
  );
}

function Pitch({
  squad,
  byId,
  captainId,
  gameweekIndex,
  onPick,
  onClear,
  onCaptain,
}: {
  squad: Squad;
  byId: Map<number, Player>;
  captainId: number | null;
  gameweekIndex: number;
  onPick: (slot: Slot) => void;
  onClear: (slotId: string) => void;
  onCaptain: (id: number | null) => void;
}) {
  const rows: Slot[][] = [
    SLOTS.filter((s) => s.starter && s.position === "GKP"),
    SLOTS.filter((s) => s.starter && s.position === "DEF"),
    SLOTS.filter((s) => s.starter && s.position === "MID"),
    SLOTS.filter((s) => s.starter && s.position === "FWD"),
  ];
  const bench = SLOTS.filter((s) => !s.starter);

  return (
    <div className="mt-8">
      {/* Flat ink, not a green pitch photograph. The layout alone reads as a
          team sheet, and a texture would fight everything else on the site. */}
      <div className="border border-line bg-ink-sunk p-4 sm:p-8 space-y-6 sm:space-y-8">
        {rows.map((row, i) => (
          <div key={i} className="flex justify-center gap-2 sm:gap-4">
            {row.map((slot) => (
              <SlotCard
                key={slot.id}
                slot={slot}
                player={squad[slot.id] ? byId.get(squad[slot.id]!) : undefined}
                isCaptain={squad[slot.id] === captainId}
                gameweekIndex={gameweekIndex}
                onPick={onPick}
                onClear={onClear}
                onCaptain={onCaptain}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="mt-2 border border-line bg-ink-raised p-4">
        <div className="kicker mb-3">Bench</div>
        <div className="flex justify-center gap-2 sm:gap-4">
          {bench.map((slot) => (
            <SlotCard
              key={slot.id}
              slot={slot}
              player={squad[slot.id] ? byId.get(squad[slot.id]!) : undefined}
              isCaptain={false}
              gameweekIndex={gameweekIndex}
              onPick={onPick}
              onClear={onClear}
              onCaptain={onCaptain}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function SlotCard({
  slot,
  player,
  isCaptain,
  gameweekIndex,
  onPick,
  onClear,
  onCaptain,
}: {
  slot: Slot;
  player: Player | undefined;
  isCaptain: boolean;
  gameweekIndex: number;
  onPick: (slot: Slot) => void;
  onClear: (slotId: string) => void;
  onCaptain: (id: number | null) => void;
}) {
  if (!player) {
    return (
      <button
        type="button"
        onClick={() => onPick(slot)}
        className="w-[4.25rem] sm:w-24 border border-dashed border-line-bright hover:border-lime text-faint hover:text-lime transition-colors py-3 grid place-items-center gap-1"
      >
        <span className="text-lg leading-none">+</span>
        <span className="kicker !text-[0.5625rem]">{slot.position}</span>
      </button>
    );
  }

  const points = player.proj?.[gameweekIndex] ?? 0;

  return (
    <div className="w-[4.25rem] sm:w-24 border border-line bg-ink hover:border-line-bright transition-colors">
      <button
        type="button"
        onClick={() => onPick(slot)}
        className="w-full p-1.5 grid place-items-center gap-1"
        title={`Replace ${player.web_name}`}
      >
        <PlayerPhoto playerCode={player.code} name={player.web_name} size={30} />
        <span className="font-display font-semibold text-[0.6875rem] leading-tight truncate w-full text-center">
          {player.web_name}
        </span>
        <span className="flex items-center gap-1 font-mono text-[0.5625rem] text-faint">
          <Badge teamCode={player.team_code} team={player.team} size={10} />
          £{player.price.toFixed(1)}
        </span>
      </button>

      <div className="flex border-t border-line">
        <span className="flex-1 grid place-items-center py-1 font-mono text-[0.625rem] font-bold text-lime tabular-nums">
          {(isCaptain ? points * 2 : points).toFixed(1)}
        </span>
        {slot.starter && (
          <button
            type="button"
            onClick={() => onCaptain(isCaptain ? null : player.id)}
            aria-pressed={isCaptain}
            title={isCaptain ? "Remove captaincy" : "Make captain"}
            className={`w-6 border-l border-line font-mono text-[0.625rem] font-bold transition-colors ${
              isCaptain ? "bg-lime text-ink" : "text-faint hover:text-chalk"
            }`}
          >
            C
          </button>
        )}
        <button
          type="button"
          onClick={() => onClear(slot.id)}
          title={`Remove ${player.web_name}`}
          className="w-6 border-l border-line font-mono text-[0.625rem] text-faint hover:text-flare transition-colors"
        >
          ×
        </button>
      </div>
    </div>
  );
}

function PickerPanel({
  slot,
  players,
  squad,
  byId,
  gameweekIndex,
  onAssign,
  onClose,
}: {
  slot: Slot | null;
  players: Player[];
  squad: Squad;
  byId: Map<number, Player>;
  gameweekIndex: number;
  onAssign: (slotId: string, playerId: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");

  const candidates = useMemo(() => {
    if (!slot) return [];
    const needle = query.trim().toLowerCase();

    return players
      .filter((p) => p.position === slot.position)
      .filter(
        (p) =>
          !needle ||
          p.web_name.toLowerCase().includes(needle) ||
          p.team.toLowerCase().includes(needle),
      )
      .map((p) => ({ player: p, reason: rejectionReason(p, slot, squad, byId) }))
      .sort((a, b) => {
        // Selectable players first, then by projection.
        if (!a.reason !== !b.reason) return a.reason ? 1 : -1;
        const ap = a.player.proj?.[gameweekIndex] ?? 0;
        const bp = b.player.proj?.[gameweekIndex] ?? 0;
        return bp - ap;
      })
      .slice(0, 120);
  }, [slot, players, query, squad, byId, gameweekIndex]);

  if (!slot) {
    return (
      <aside className="border border-line-bright p-6 h-fit xl:sticky xl:top-20">
        <div className="kicker">Picker</div>
        <p className="mt-3 text-sm text-dim leading-relaxed">
          Tap an empty shirt to fill it. The list only offers players who fit that slot,
          your remaining budget and the three-per-club limit — anything that would be
          illegal is greyed out with the reason.
        </p>
        <p className="mt-4 text-sm text-faint leading-relaxed">
          Your squad saves in this browser as you go. Nothing is sent anywhere.
        </p>
      </aside>
    );
  }

  return (
    <aside className="border border-line-bright h-fit xl:sticky xl:top-20 max-h-[calc(100dvh-6rem)] flex flex-col">
      <div className="flex items-baseline justify-between gap-4 p-4 border-b border-line">
        <div>
          <div className="kicker">Choose a {slot.position}</div>
          <div className="mt-1 font-mono text-xs text-faint">
            {slot.starter ? "Starting XI" : "Bench"}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="font-mono text-xs text-faint hover:text-chalk"
        >
          Close
        </button>
      </div>

      <div className="p-4 border-b border-line">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name or club"
          aria-label="Search players"
          className="w-full bg-ink-raised border border-line-bright px-3 py-2 text-sm placeholder:text-faint focus:border-lime focus:outline-none"
        />
      </div>

      <ul className="overflow-y-auto">
        {candidates.map(({ player, reason }) => (
          <li key={player.id}>
            <button
              type="button"
              disabled={reason !== null}
              onClick={() => onAssign(slot.id, player.id)}
              className="w-full flex items-center gap-3 px-4 py-2 border-b border-line text-left transition-colors enabled:hover:bg-ink-raised disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <PlayerPhoto playerCode={player.code} name={player.web_name} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block font-display font-semibold text-sm tracking-tight truncate">
                  {player.web_name}
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
                  <Badge teamCode={player.team_code} team={player.team} size={11} />
                  {reason ?? `${player.team} · ${player.selected_by_percent.toFixed(1)}% owned`}
                </span>
              </span>
              <span className="text-right shrink-0">
                <span className="block font-mono text-sm tabular-nums">
                  £{player.price.toFixed(1)}
                </span>
                <span className="block font-mono text-[0.625rem] text-lime tabular-nums">
                  {(player.proj?.[gameweekIndex] ?? 0).toFixed(1)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
