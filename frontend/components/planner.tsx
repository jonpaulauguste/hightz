"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { ChipsPanel } from "@/components/chips-panel";
import { FixtureStrip } from "@/components/fixture-strip";
import { createLocalStore } from "@/lib/local-store";
import {
  POSITIONS,
  SQUAD_SHAPE,
  STARTING_XI,
  type Squad,
  canSubstitute,
  emptySquad,
  normalise,
  positionOf,
  projectedPoints,
  rejectionReason,
  substitute,
  summarise,
  withPlayer,
  withoutPlayer,
} from "@/lib/squad";
import { useTeamId } from "@/lib/use-team-id";
import type { Gameweek, Player, Position, Rules, TickerCell } from "@/lib/types";

// Stays in the browser — same reasoning as the team ID: no accounts, no
// database, nothing of the reader's to leak.
const squadStore = createLocalStore<unknown>("hightz.squad.v2", null);

interface Pick {
  element: number;
  position: number;
  is_captain: boolean;
}

/** Which slot the picker is filling. */
interface SlotRef {
  position: Position;
  index: number;
}

export function Planner({
  players,
  gameweeks,
  rules,
  horizon,
  fixturesByTeam,
}: {
  players: Player[];
  gameweeks: Gameweek[];
  rules: Rules;
  /** Gameweek numbers the planner projects over. */
  horizon: number[];
  /** club short name -> that club's fixtures across `horizon`. */
  fixturesByTeam: Record<string, TickerCell[][]>;
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const stored = squadStore.use();
  const squad = useMemo(() => normalise(stored, byId), [stored, byId]);

  const [activeSlot, setActiveSlot] = useState<SlotRef | null>(null);
  const [subbing, setSubbing] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [gameweekIndex, setGameweekIndex] = useState(0);
  const [importState, setImportState] = useState<string | null>(null);
  const [usedChips, setUsedChips] = useState<string[]>([]);

  const teamId = useTeamId();

  const summary = summarise(squad, byId);
  const projected = projectedPoints(squad, byId, gameweekIndex);
  const upcoming = gameweeks.filter((gw) => horizon.includes(gw.id));

  function save(next: Squad) {
    squadStore.set(next);
  }

  function assign(slot: SlotRef, player: Player) {
    save(withPlayer(squad, slot.position, slot.index, player, byId, gameweekIndex));
    setActiveSlot(null);
    setSubbing(null);
  }

  function clearSlot(slot: SlotRef) {
    save(withoutPlayer(squad, slot.position, slot.index, byId, gameweekIndex));
    setSubbing(null);
  }

  function setCaptain(id: number | null) {
    save({ ...squad, captain: id });
  }

  /**
   * Tap-tap substitution: first tap arms a player, second tap swaps them.
   *
   * Chosen over drag-and-drop because it works identically with a mouse, a
   * finger and a keyboard, and because a fifteen-shirt pitch on a phone is a
   * bad place to be dragging things.
   */
  function swap(a: number, b: number) {
    const next = substitute(squad, a, b, byId) ?? substitute(squad, b, a, byId);
    if (next) save(next);
  }

  function tapPlayer(id: number) {
    if (subbing === null) {
      setSubbing(id);
      return;
    }
    if (subbing === id) {
      setSubbing(null);
      return;
    }

    swap(subbing, id);
    setSubbing(null);
  }

  /* Drag-and-drop mirrors the tap path exactly — same validation, same swap.
     Both exist because they suit different inputs: dragging is quicker with a
     mouse, tapping is the only one that works with a keyboard or a screen
     reader, and neither is allowed to do something the other cannot. */
  function dropOn(targetId: number) {
    if (dragging !== null && dragging !== targetId) swap(dragging, targetId);
    setDragging(null);
  }

  function reset() {
    squadStore.set(emptySquad());
    setSubbing(null);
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

      const picks = (body.picks ?? []) as Pick[];
      let next = emptySquad();
      const cursor: Record<Position, number> = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };

      // FPL orders picks 1-15, with 1-11 the starting eleven. Slot each player
      // into the next free space for their position, then set the eleven
      // directly rather than relying on auto-start.
      for (const pick of picks) {
        const player = byId.get(pick.element);
        if (!player) continue;
        const index = cursor[player.position];
        if (index >= SQUAD_SHAPE[player.position]) continue;
        cursor[player.position] += 1;
        next = withPlayer(next, player.position, index, player, byId);
      }

      const starterIds = picks
        .filter((p) => p.position <= STARTING_XI)
        .map((p) => p.element)
        .filter((id) => byId.has(id));

      next = {
        ...next,
        starters: starterIds,
        captain: picks.find((p) => p.is_captain)?.element ?? null,
      };

      save(next);
      // History records which chips have already been played, so the panel can
      // strike them through rather than offering them again.
      setUsedChips(
        ((body.chips ?? []) as Array<{ name: string }>).map((chip) => chip.name),
      );
      setImportState(`Loaded your Gameweek ${gameweek} squad.`);
    } catch {
      setImportState("Could not reach the server.");
    }
  }

  return (
    <div className="grid xl:grid-cols-[1fr_minmax(0,26rem)] gap-8 xl:gap-12">
      <div>
        <div className="rule flex flex-wrap items-baseline gap-x-8 gap-y-4 py-4">
          <Figure label="Picked" value={`${summary.filled}/15`} />
          <Figure
            label="Cost"
            value={`£${summary.cost.toFixed(1)}m`}
            tone={summary.overBudget ? "bad" : undefined}
          />
          <Figure
            label="Bank"
            value={`£${summary.bank.toFixed(1)}m`}
            tone={summary.bank < 0 ? "bad" : undefined}
          />
          <Figure
            label="Shape"
            value={summary.formationLabel}
            tone={summary.legalFormation ? undefined : "bad"}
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

        {(summary.overBudget || summary.clubBreaches.length > 0) && (
          <div className="mt-4 border-l-2 border-flare pl-4 text-sm space-y-1">
            {summary.overBudget && (
              <p className="text-chalk">
                Over budget by £{Math.abs(summary.bank).toFixed(1)}m. FPL gives you £
                {rules.budget.toFixed(1)}m.
              </p>
            )}
            {summary.clubBreaches.length > 0 && (
              <p className="text-chalk">
                More than {rules.max_per_club} players from {summary.clubBreaches.join(", ")}.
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
          {summary.filled > 0 && (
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

        <p className="mt-4 text-xs text-faint leading-relaxed max-w-2xl">
          {subbing !== null ? (
            <span className="text-lime">
              Tap a highlighted player to swap them in. Anything greyed out would leave an
              illegal shape.
            </span>
          ) : (
            <>
              Drag a shirt onto another to swap them, or tap one then the other. Your
              formation follows whoever is on the pitch — three at the back and five in
              midfield is just as valid as four and four.
            </>
          )}
        </p>

        <Pitch
          squad={squad}
          byId={byId}
          fixturesByTeam={fixturesByTeam}
          gameweekIndex={gameweekIndex}
          subbing={subbing}
          dragging={dragging}
          onDragStart={setDragging}
          onDragEnd={() => setDragging(null)}
          onDrop={dropOn}
          onOpenPicker={setActiveSlot}
          onClear={clearSlot}
          onCaptain={setCaptain}
          onTap={tapPlayer}
        />

        <ChipsPanel
          rules={rules}
          gameweeks={gameweeks}
          usedChips={usedChips}
          selectedGameweek={upcoming[gameweekIndex]?.id ?? 1}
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

function Figure({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const colour = tone === "bad" ? "text-flare" : tone === "good" ? "text-lime" : "text-chalk";
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${colour}`}>{value}</div>
    </div>
  );
}

interface PitchProps {
  squad: Squad;
  byId: Map<number, Player>;
  fixturesByTeam: Record<string, TickerCell[][]>;
  gameweekIndex: number;
  subbing: number | null;
  dragging: number | null;
  onDragStart: (id: number) => void;
  onDragEnd: () => void;
  onDrop: (id: number) => void;
  onOpenPicker: (slot: SlotRef) => void;
  onClear: (slot: SlotRef) => void;
  onCaptain: (id: number | null) => void;
  onTap: (id: number) => void;
}

function Pitch(props: PitchProps) {
  const { squad, byId } = props;

  // Rows are built from who is actually starting, so the shape on screen is
  // the shape of the team rather than a fixed template.
  const starterRows = POSITIONS.map((position) =>
    squad.starters
      .filter((id) => byId.get(id)?.position === position)
      .map((id) => ({ id, position })),
  );

  // Empty slots still need somewhere to live. Any unfilled slot for a position
  // is offered on the pitch row while there is room in the eleven.
  const emptySlots: Record<Position, number[]> = { GKP: [], DEF: [], MID: [], FWD: [] };
  for (const position of POSITIONS) {
    squad.picks[position].forEach((id, index) => {
      if (id === undefined) emptySlots[position].push(index);
    });
  }

  const roomInXI = squad.starters.length < STARTING_XI;

  /**
   * The bench is always exactly four tiles: one keeper, three outfield.
   *
   * FPL's squad is always 2 GKP / 5 DEF / 5 MID / 3 FWD = 15, and the starting
   * eleven is always 11, so the bench is always the remaining four — never
   * more, never fewer, even mid-build with an incomplete squad. Earlier this
   * rendered every unfilled slot on the bench, which meant a half-built squad
   * showed a dozen placeholders instead of four.
   *
   * One slot comes from GKP (there are always at least one non-starting GKP
   * slot, since starters can include at most one keeper), then up to three
   * more from DEF, MID, FWD in that order — filled players first in each
   * position's own slot order, so an actual bench player never gets bumped by
   * an empty slot ahead of them.
   */
  const benchSlots: Array<{ position: Position; index: number }> = [];
  for (const position of POSITIONS) {
    const cap = position === "GKP" ? 1 : 4 - benchSlots.length;
    const indices = squad.picks[position]
      .map((id, index) => ({ id, index }))
      .filter(({ id }) => id === undefined || !squad.starters.includes(id))
      .map(({ index }) => index)
      .slice(0, cap);

    for (const index of indices) benchSlots.push({ position, index });
  }

  return (
    <div className="mt-6">
      <div className="pitch border border-line p-4 sm:p-8 space-y-6 sm:space-y-10">
        <div aria-hidden className="pitch-box top-0 h-[13%] w-[46%]" />
        <div aria-hidden className="pitch-box top-0 h-[5.5%] w-[22%]" />

        {POSITIONS.map((position, row) => {
          const starters = starterRows[row];
          // Offer at most one empty slot per row, so an unfilled squad does not
          // render fifteen placeholders on the grass.
          const placeholder = roomInXI ? emptySlots[position][0] : undefined;
          if (starters.length === 0 && placeholder === undefined) return null;

          return (
            <div key={position} className="relative flex justify-center gap-2 sm:gap-3">
              {starters.map(({ id }) => (
                <PlayerCard key={id} id={id} onPitch {...props} />
              ))}
              {placeholder !== undefined && (
                <EmptyCard
                  key={`${position}-${placeholder}`}
                  position={position}
                  onClick={() => props.onOpenPicker({ position, index: placeholder })}
                  onPitch
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-2 border border-line bg-ink-raised p-4">
        <div className="kicker mb-3">Bench</div>
        <div className="flex justify-center gap-2 sm:gap-3">
          {benchSlots.map(({ position, index }) => {
            const id = squad.picks[position][index];
            return id !== undefined ? (
              <PlayerCard key={`${position}-${index}`} id={id} onPitch={false} {...props} />
            ) : (
              <EmptyCard
                key={`${position}-${index}`}
                position={position}
                onClick={() => props.onOpenPicker({ position, index })}
                onPitch={false}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

function EmptyCard({
  position,
  onClick,
  onPitch,
}: {
  position: Position;
  onClick: () => void;
  onPitch: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-[5rem] sm:w-[6.25rem] py-3 grid place-items-center gap-1 border border-dashed transition-colors ${
        onPitch
          ? "border-white/25 bg-ink/40 text-chalk/50 hover:border-lime hover:text-lime"
          : "border-line-bright text-faint hover:border-lime hover:text-lime"
      }`}
    >
      <span className="text-lg leading-none">+</span>
      <span className="kicker !text-[0.5625rem] !text-current">{position}</span>
    </button>
  );
}

function PlayerCard({
  id,
  onPitch,
  squad,
  byId,
  gameweekIndex,
  subbing,
  dragging,
  fixturesByTeam,
  onDragStart,
  onDragEnd,
  onDrop,
  onOpenPicker,
  onClear,
  onCaptain,
  onTap,
}: PitchProps & { id: number; onPitch: boolean }) {
  const player = byId.get(id);
  if (!player) return null;

  const position = positionOf(squad, id);
  const index = position ? squad.picks[position].indexOf(id) : -1;

  const isCaptain = squad.captain === id;

  // A player is "active" if they are the one being moved, whether that move
  // started with a tap or a drag. Both produce the same highlight states so
  // the two interactions look identical.
  const active = subbing ?? dragging;
  const armed = active === id;
  const eligible = active !== null && !armed && canSubstitute(squad, active, id, byId);
  const blocked = active !== null && !armed && !eligible;

  const points = player.proj?.[gameweekIndex] ?? 0;

  return (
    <div
      draggable={!blocked}
      onDragStart={(event) => {
        // Firefox requires data on the transfer or the drag never starts.
        event.dataTransfer.setData("text/plain", String(id));
        event.dataTransfer.effectAllowed = "move";
        onDragStart(id);
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        // preventDefault is what marks an element as a valid drop target.
        if (eligible) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={(event) => {
        if (!eligible) return;
        event.preventDefault();
        onDrop(id);
      }}
      className={`w-[5rem] sm:w-[6.25rem] border transition-all ${
        armed
          ? "border-lime ring-1 ring-lime"
          : eligible
            ? "border-lime/70 border-dashed"
            : "border-black/40"
      } ${blocked ? "opacity-30" : ""} ${dragging === id ? "opacity-50" : ""} ${
        onPitch ? "bg-ink/95" : "bg-ink"
      } ${!blocked ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <button
        type="button"
        onClick={() => onTap(id)}
        disabled={blocked}
        className="w-full p-1.5 grid place-items-center gap-1 disabled:cursor-not-allowed"
        title={armed ? "Tap another player to swap" : `Substitute ${player.web_name}`}
      >
        <PlayerPhoto playerCode={player.code} name={player.web_name} size={30} />
        <span className="font-display font-semibold text-[0.6875rem] leading-tight truncate w-full text-center">
          {player.web_name}
        </span>
        <span className="flex items-center gap-1 font-mono text-[0.5625rem] text-faint">
          <Badge teamCode={player.team_code} team={player.team} size={10} />
          £{player.price.toFixed(1)}
        </span>

        {/* The next five, so you can see the run you are buying into rather
            than only this week's number. */}
        <FixtureStrip
          cells={fixturesByTeam[player.team] ?? []}
          highlight={gameweekIndex}
          compact={!onPitch}
        />
      </button>

      <div className="flex border-t border-black/40">
        <span className="flex-1 grid place-items-center py-1 font-mono text-[0.625rem] font-bold text-lime tabular-nums">
          {(isCaptain ? points * 2 : points).toFixed(1)}
        </span>
        {onPitch && (
          <button
            type="button"
            onClick={() => onCaptain(isCaptain ? null : id)}
            aria-pressed={isCaptain}
            title={isCaptain ? "Remove captaincy" : "Make captain"}
            className={`w-5 border-l border-black/40 font-mono text-[0.625rem] font-bold transition-colors ${
              isCaptain ? "bg-lime text-ink" : "text-faint hover:text-chalk"
            }`}
          >
            C
          </button>
        )}
        <button
          type="button"
          onClick={() => position && onOpenPicker({ position, index })}
          title={`Replace ${player.web_name}`}
          className="w-5 border-l border-black/40 font-mono text-[0.625rem] text-faint hover:text-chalk transition-colors"
        >
          ⇄
        </button>
        <button
          type="button"
          onClick={() => position && onClear({ position, index })}
          title={`Remove ${player.web_name}`}
          className="w-5 border-l border-black/40 font-mono text-[0.625rem] text-faint hover:text-flare transition-colors"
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
  slot: SlotRef | null;
  players: Player[];
  squad: Squad;
  byId: Map<number, Player>;
  gameweekIndex: number;
  onAssign: (slot: SlotRef, player: Player) => void;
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
      .map((p) => ({
        player: p,
        reason: rejectionReason(p, slot.position, slot.index, squad, byId),
      }))
      .sort((a, b) => {
        if (!a.reason !== !b.reason) return a.reason ? 1 : -1;
        return (b.player.proj?.[gameweekIndex] ?? 0) - (a.player.proj?.[gameweekIndex] ?? 0);
      })
      .slice(0, 120);
  }, [slot, players, query, squad, byId, gameweekIndex]);

  if (!slot) {
    return (
      <aside className="border border-line-bright p-6 h-fit xl:sticky xl:top-20">
        <div className="kicker">Picker</div>
        <p className="mt-3 text-sm text-dim leading-relaxed">
          Tap an empty shirt to fill it. The list only offers players who fit that slot, your
          remaining budget and the three-per-club limit — anything illegal is greyed out with
          the reason.
        </p>
        <p className="mt-4 text-sm text-dim leading-relaxed">
          Once you have players on the pitch, drag one onto another to substitute — or tap
          one then the other, which works with a keyboard too. The formation readout
          updates as you go and turns red if the shape is not legal.
        </p>
        <p className="mt-4 text-sm text-faint leading-relaxed">
          Your squad saves in this browser. Nothing is sent anywhere.
        </p>
      </aside>
    );
  }

  return (
    <aside className="border border-line-bright h-fit xl:sticky xl:top-20 max-h-[calc(100dvh-6rem)] flex flex-col">
      <div className="flex items-baseline justify-between gap-4 p-4 border-b border-line">
        <div className="kicker">Choose a {slot.position}</div>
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
              onClick={() => onAssign(slot, player)}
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
