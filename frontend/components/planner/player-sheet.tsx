"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { FixtureChips } from "@/components/squad-card";
import { fill, PLAYER_SHEET as COPY } from "@/content/copy";
import { captainGain, starterToReplace, type Suggestion, swapPartners, transferCost, type WeekState } from "@/lib/plan";
import { describeDuties, duties } from "@/lib/set-pieces";
import type { Player, TickerCell } from "@/lib/types";

/** Gameweeks of fixtures and projections shown. */
const AHEAD = 6;

const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}`;

/**
 * Everything you can do with one player in one gameweek, opened by tapping his
 * card on the planner's pitch. A sheet from the bottom on a phone, a panel in
 * the middle on anything wider.
 *
 * Each action says what it would do before it is pressed: the points an
 * armband is worth, who makes way, what a transfer costs. The sheet only
 * reports a choice; the planner makes it.
 *
 * A native modal <dialog>, so the browser keeps focus inside, closes it on
 * Escape and returns focus to the card.
 */
export function PlayerSheet({
  player,
  players,
  byId,
  state,
  gameweeks,
  fixtures,
  owned,
  building,
  tripleAvailable,
  suggestion,
  span,
  onCaptain,
  onVice,
  onSwap,
  onTransfer,
  onReplace,
  onUndoTransfer,
  onRemove,
  onDismiss,
}: {
  player: Player;
  /** Every player, to place him in his club's set-piece order. */
  players: Player[];
  byId: Map<number, Player>;
  state: WeekState;
  /** The gameweek ids in the plan. */
  gameweeks: number[];
  /** His club's fixtures, one list per gameweek in the plan. */
  fixtures: TickerCell[][];
  owned: { label: string; value: string };
  /** The squad is not complete, so there are no captains or transfers yet. */
  building: boolean;
  /** Triple Captain could be played this gameweek and no other chip is. */
  tripleAvailable: boolean;
  /** The best move that sells him, if one gains points. */
  suggestion?: Suggestion;
  /** The gameweeks the suggestion is judged over, in words. */
  span: string;
  onCaptain: (triple: boolean) => void;
  onVice: () => void;
  onSwap: () => void;
  onTransfer: () => void;
  onReplace: (suggestion: Suggestion) => void;
  onUndoTransfer: () => void;
  onRemove: () => void;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  useEffect(() => {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    // The name first, so a screen reader starts with whose sheet this is.
    heading.current?.focus();
  }, []);

  const { squad, index, chip } = state;
  const name = (id: number | null | undefined) => (id == null ? "" : (byId.get(id)?.web_name ?? ""));
  const starting = squad.starters.includes(player.id);
  const isCaptain = squad.captain === player.id;
  const isVice = squad.vice === player.id;
  const triple = chip === "3xc";
  const off = starting ? null : starterToReplace(squad, player.id, byId, index);
  const points = (id: number) => byId.get(id)?.proj?.[index] ?? 0;
  const bench =
    !starting && off !== null
      ? fill(COPY.comesOn, { name: name(off), gain: signed(Math.round((points(player.id) - points(off)) * 10) / 10) })
      : null;
  const blank = (fixtures[index] ?? []).length === 0;
  const boughtFor = state.transfers.find((t) => t.in === player.id)?.out;
  const canSwap = swapPartners(squad, player.id, byId).size > 0;
  const cost = transferCost(state, player.id);
  const incoming = suggestion && byId.get(suggestion.in);
  const line = describeDuties(duties(player, players));
  const news = player.status !== "a" ? player.news : null;
  const out = (player.chance_of_playing_next_round ?? 0) < 50;

  const gain = captainGain(squad, player.id, byId, index, chip);
  const armband = isCaptain
    ? COPY.alreadyCaptain
    : blank
      ? COPY.noMatch
      : fill(gain === 0 ? COPY.captainLevel : COPY.captainGain, { gain: signed(gain), name: name(squad.captain) });

  const sale =
    boughtFor !== undefined
      ? COPY.transferChange
      : cost > 0
        ? fill(COPY.transferHit, { points: cost })
        : chip === "wildcard" || chip === "freehit"
          ? COPY.transferChip
          : COPY.transferFree;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onClose={onDismiss}
      // The dialog's own box is fully covered by its content, so a click that
      // lands on the dialog itself is on the backdrop.
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="hz-sheet m-0 mx-auto mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-lg border border-line-bright bg-ink-raised p-0 text-chalk backdrop:bg-ink/75 max-sm:border-x-0 max-sm:border-b-0 sm:m-auto sm:w-[27rem] sm:rounded-lg"
    >
      <div className="pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center gap-3 border-b border-line py-3 pl-4 pr-2">
          <span className="size-14 shrink-0 overflow-hidden rounded-md bg-ink">
            <PlayerPhoto playerCode={player.code} name={player.web_name} fill className="!bg-transparent" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id={headingId}
              ref={heading}
              tabIndex={-1}
              className="truncate text-xl font-bold leading-tight tracking-tight focus:outline-none"
            >
              {player.web_name}
              <span className="sr-only">{fill(COPY.inGameweek, { gameweek: state.gameweek })}</span>
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-dim">
              <Badge teamCode={player.team_code} team={player.team} size={14} />
              {player.team} {player.position}, Gameweek {state.gameweek}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={COPY.close}
            className="grid size-11 shrink-0 place-items-center text-dim transition-colors hover:text-chalk"
          >
            <X size={20} strokeWidth={1.75} aria-hidden />
          </button>
        </div>

        {news && (
          <p className="flex items-baseline gap-2 border-b border-line px-4 py-2.5 text-sm">
            <span aria-hidden className={`size-2 shrink-0 rounded-full ${out ? "bg-flare" : "bg-caution"}`} />
            {news}
          </p>
        )}

        {!building && (
          <div className="grid grid-cols-2 gap-2 p-4">
            <Action
              primary
              disabled={isCaptain}
              onClick={() => onCaptain(triple)}
              label={triple ? COPY.makeTriple : COPY.makeCaptain}
              detail={armband}
              extra={bench}
            />
            <Action
              disabled={isVice}
              onClick={onVice}
              label={COPY.makeVice}
              detail={
                isVice
                  ? COPY.alreadyVice
                  : isCaptain
                    ? fill(COPY.viceSwap, { name: name(squad.vice) })
                    : (bench ?? fill(COPY.viceFor, { name: name(squad.vice) }))
              }
            />
            <Action
              disabled={!canSwap}
              onClick={onSwap}
              label={COPY.substitute}
              detail={canSwap ? (starting ? COPY.swapOff : COPY.swapOn) : COPY.swapNobody}
            />
            <Action
              onClick={onTransfer}
              label={COPY.transferOut}
              detail={sale}
              tone={cost > 0 && boughtFor === undefined ? "bad" : undefined}
            />
            {tripleAvailable && (
              <Action
                wide
                onClick={() => onCaptain(true)}
                label={isCaptain ? COPY.playTripleCaptain : COPY.playTriple}
                detail={
                  blank
                    ? COPY.noMatch
                    : fill(COPY.tripleGain, { gain: signed(captainGain(squad, player.id, byId, index, chip, "3xc")) })
                }
                extra={bench}
              />
            )}
            {boughtFor !== undefined && (
              <Action
                wide
                onClick={onUndoTransfer}
                label={COPY.undoTransfer}
                detail={fill(COPY.undoBrings, { name: name(boughtFor) })}
              />
            )}
          </div>
        )}
        {building && (
          <div className="grid grid-cols-2 gap-2 p-4">
            <Action
              disabled={!canSwap}
              onClick={onSwap}
              label={COPY.substitute}
              detail={canSwap ? (starting ? COPY.swapOff : COPY.swapOn) : COPY.swapNobody}
            />
            <Action onClick={onRemove} label={COPY.remove} detail={COPY.removeDetail} />
          </div>
        )}

        {suggestion && incoming && (
          <div className="flex items-center gap-3 border-t border-line px-4 py-3">
            <PlayerPhoto playerCode={incoming.code} name={incoming.web_name} size={32} />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-dim">{COPY.bestReplacement}</p>
              <p className="truncate text-sm font-semibold">
                {incoming.web_name}{" "}
                <span className="font-normal text-dim">
                  {incoming.team}, £{incoming.price.toFixed(1)}m
                </span>
              </p>
              <p className="text-xs text-dim">
                <span className="font-mono font-bold text-rise">{signed(suggestion.net)} xP</span> {span}
                {suggestion.net !== suggestion.gain && `, ${COPY.afterHit}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onReplace(suggestion)}
              aria-label={fill(COPY.replaceWith, { name: incoming.web_name })}
              className="hz-press min-h-11 shrink-0 border border-line-bright px-3 text-sm font-medium transition-colors hover:border-lime hover:text-lime"
            >
              {COPY.replace}
            </button>
          </div>
        )}

        <div className="border-t border-line px-4 py-3">
          <div className="grid grid-cols-6 gap-1">
            {gameweeks.slice(index, index + AHEAD).map((gameweek, offset) => (
              <div key={gameweek} className="min-w-0 text-center">
                <p className="mb-1 font-mono text-2xs text-faint">GW{gameweek}</p>
                <FixtureChips fixtures={[fixtures[index + offset] ?? []]} />
                <p className="mt-1 font-mono text-xs font-bold tabular-nums">
                  {(player.proj?.[index + offset] ?? 0).toFixed(1)}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-2xs text-faint">{COPY.fixturesKey}</p>
        </div>

        <div className="border-t border-line px-4 py-3 text-sm text-dim">
          <p>
            £{player.price.toFixed(1)}m, {fill(owned.label, { value: owned.value })}
            {line && `. ${line}`}.
          </p>
          <PlayerLink id={player.id} plain className="link-rule mt-3 text-chalk">
            {COPY.profile}
          </PlayerLink>
        </div>
      </div>
    </dialog>
  );
}

/**
 * One thing you can do, and what it would mean. An action that cannot apply
 * stays reachable with its reason, rather than vanishing or going mute.
 */
function Action({
  label,
  detail,
  extra,
  onClick,
  primary = false,
  wide = false,
  disabled = false,
  tone,
}: {
  label: string;
  detail: ReactNode;
  /** A second consequence, such as who makes way. */
  extra?: string | null;
  onClick: () => void;
  primary?: boolean;
  wide?: boolean;
  disabled?: boolean;
  tone?: "bad";
}) {
  const look = disabled
    ? "cursor-not-allowed border-line text-dim"
    : primary
      ? "hz-press border-lime bg-lime text-ink hover:bg-lime-sunk"
      : "hz-press border-line-bright bg-ink transition-colors hover:border-lime";
  const quiet = disabled ? "" : primary ? "text-ink" : tone === "bad" ? "text-flare" : "text-dim";

  return (
    <button
      type="button"
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      className={`flex min-h-16 flex-col justify-center border px-3 py-2 text-left ${wide ? "col-span-2" : ""} ${look}`}
    >
      <span className="text-sm font-bold leading-tight">{label}</span>
      <span className={`mt-1 text-xs leading-snug ${quiet}`}>{detail}</span>
      {extra && !disabled && <span className={`text-xs leading-snug ${quiet}`}>{extra}</span>}
    </button>
  );
}
