"use client";

import { ArrowUpDown, X } from "lucide-react";
import { useRef } from "react";

import { PITCH_CARD_SIZE, PitchCard, WIDE_CARDS_ONLY } from "@/components/planner/pitch-card";
import { fill, PLANNER } from "@/content/copy";
import { swapPartners } from "@/lib/plan";
import { setPieces } from "@/lib/set-pieces";
import { layout, POSITIONS, type Squad, type Tile } from "@/lib/squad";
import type { Player, Position, TickerCell } from "@/lib/types";
import { useCardDrag } from "@/lib/use-card-drag";
import { useFlip } from "@/lib/use-flip";

export type Selection =
  /**
   * His sheet is open; or he is highlighted, waiting for a teammate to swap
   * with or a player from the market to replace him; or his card is being dragged.
   */
  | { kind: "sheet" | "swap" | "drag"; id: number }
  | { kind: "slot"; position: Position; index: number }
  | null;

interface PitchProps {
  squad: Squad;
  byId: Map<number, Player>;
  /** Index into each player's projection and fixture lists. */
  index: number;
  fixturesByTeam: Record<string, TickerCell[][]>;
  selection: Selection;
  /** While a player is highlighted or dragged, who he can swap with. */
  swappable: Set<number> | null;
  /** Ids bought this gameweek, marked on their shirts. */
  incoming: Set<number>;
  tripleCaptain: boolean;
  /** Ownership among managers near your rank, when a team has been loaded. */
  near: { label: string; owned: Record<number, number> } | null;
  onPlayer: (id: number) => void;
  /** The arrows on his card: start a swap, complete it or call it off. */
  onSwap: (id: number) => void;
  /** His card was picked up. */
  onLift: (id: number) => void;
  /** And let go over another card, or over nothing. */
  onDrop: (id: number, over: number | null) => void;
  onSlot: (position: Position, index: number) => void;
}

/** Spread across the pitch, so each line reads as a formation. */
const ROW = "flex justify-around gap-1 scroll-mt-32 scroll-mb-24";

/**
 * The squad for one gameweek: the eleven in formation, the bench beneath.
 *
 * The layout comes from lib/squad.ts, so the formation on screen is always the
 * one the rules produce — never a fixed grid the squad has to be forced into.
 */
export function Pitch(props: PitchProps) {
  const { pitch, bench } = layout(props.squad, props.byId);
  const rows: Position[] = POSITIONS;

  // A substitution or a new gameweek moves each player from the slot they
  // were in to the slot they are in now, so a swap reads as two people
  // trading places rather than two cards changing their faces.
  const container = useRef<HTMLDivElement>(null);
  const order = [...rows.flatMap((position) => pitch[position]), ...bench]
    .map((tile) => tile.playerId ?? "-")
    .join(",");
  useFlip(container, order);
  useCardDrag(container, {
    onLift: (id) => {
      if (swapPartners(props.squad, id, props.byId).size === 0) return false;
      props.onLift(id);
      return true;
    },
    onDrop: props.onDrop,
  });

  const cardKey = props.near ? fill(PLANNER.cardKeyNear, { ranks: props.near.label }) : PLANNER.cardKey;
  const [keyStart, keyEnd] = cardKey.split("{price}");

  return (
    // On phones the pitch runs to the screen's edges (undoing the page's px-4),
    // since every pixel of width goes into the cards.
    <div ref={container} className="@container relative -mx-4 sm:mx-0">
      <div className="pitch isolate px-1 py-3 sm:rounded-t-lg">
        <span aria-hidden className="pitch-box top-0 h-[14%] w-[44%]" />
        <span aria-hidden className="pitch-box top-0 h-[6%] w-[20%]" />
        {/* Above the centre circle and halfway line, which would cross faces. */}
        <div className="relative z-10 flex flex-col gap-2 @lg:gap-3">
          {rows.map((position) => (
            <div key={position} className={ROW}>
              {pitch[position].map((tile) => (
                <TileCard key={`${tile.position}-${tile.index}`} tile={tile} {...props} />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="border border-t-0 border-line bg-ink-raised px-1 pt-1.5 pb-2 max-sm:border-x-0 sm:rounded-b-lg">
        <div className="kicker mb-1 text-center">Bench</div>
        <div className={ROW}>
          {bench.map((tile, at) => (
            <div key={`${tile.position}-${tile.index}`} className="flex flex-col items-center gap-1 scroll-mt-32 scroll-mb-24">
              {/* Keeper, then subs 1-3 in the order they come on. */}
              <span className="font-mono text-2xs text-faint">{at === 0 ? "GK" : at}</span>
              <TileCard tile={tile} {...props} />
            </div>
          ))}
        </div>
        <p className="mt-2 px-2 text-center text-2xs text-faint">
          {keyStart}
          <span className={WIDE_CARDS_ONLY}>{PLANNER.cardKeyPrice}</span>
          {keyEnd}
        </p>
      </div>
    </div>
  );
}

function TileCard({ tile, ...props }: PitchProps & { tile: Tile }) {
  const player = tile.playerId !== undefined ? props.byId.get(tile.playerId) : undefined;

  if (!player) {
    const selected =
      props.selection?.kind === "slot" &&
      props.selection.position === tile.position &&
      props.selection.index === tile.index;
    return (
      <button
        type="button"
        onClick={() => props.onSlot(tile.position, tile.index)}
        aria-pressed={selected}
        aria-label={`Empty ${tile.position} slot`}
        className={`grid ${PITCH_CARD_SIZE} rounded-md border border-dashed transition-colors ${
          selected ? "border-lime text-lime bg-ink/60" : "border-white/20 text-white/50 hover:border-lime hover:text-lime"
        }`}
      >
        {/* An unseen card holds the slot at exactly a filled card's height.
            -m-px: the dashed border must not add to it. */}
        <span aria-hidden className="invisible col-start-1 row-start-1 -m-px block min-w-0">
          <PitchCard name="-" photoCode={0} team="" fixtures={[[], [], []]} left="-" price="-" right="-" />
        </span>
        <span className="col-start-1 row-start-1 flex flex-col items-center justify-center gap-1">
          <span aria-hidden className="text-xl leading-none">+</span>
          <span className="font-mono text-2xs">{tile.position}</span>
        </span>
      </button>
    );
  }

  return <PlayerCard player={player} {...props} />;
}

function PlayerCard({ player, ...props }: PitchProps & { player: Player }) {
  const selected = props.selection !== null && props.selection.kind !== "slot" && props.selection.id === player.id;
  const swapping = props.swappable !== null;
  const partner = props.swappable?.has(player.id) ?? false;
  // A squad still being built can hold a player nobody can swap with yet.
  const canSwap = swapping ? selected || partner : swapPartners(props.squad, player.id, props.byId).size > 0;
  const captain = props.squad.captain === player.id;
  const xp = player.proj?.[props.index] ?? 0;
  const flagged = player.status !== "a";
  const near = props.near ? props.near.owned[player.id] : undefined;
  const ownership = `Owned by ${player.selected_by_percent.toFixed(1)}% of all managers${
    props.near ? `, ${near === undefined ? "under 1%" : `${near.toFixed(0)}%`} of managers ranked ${props.near.label}` : ""
  }`;

  const upcoming = props.fixturesByTeam[player.team] ?? [];

  return (
    <div
      data-flip={player.id}
      className={`${PITCH_CARD_SIZE} group/card relative select-none rounded-md [-webkit-touch-callout:none]`}
    >
      <button
        type="button"
        onClick={() => props.onPlayer(player.id)}
        aria-haspopup={swapping ? undefined : "dialog"}
        aria-pressed={swapping ? selected : undefined}
        aria-disabled={(swapping && !selected && !partner) || undefined}
        data-player={player.id}
        title={[flagged && player.news ? player.news : "", ownership].filter(Boolean).join(" · ")}
        className={`block w-full scroll-mt-32 scroll-mb-24 rounded-md transition-[box-shadow,opacity] ${
          selected
            ? "ring-2 ring-lime"
            : swapping && !partner
              ? "opacity-35"
              : partner
                ? "ring-2 ring-white/60 hover:ring-lime group-data-over/card:ring-4 group-data-over/card:ring-lime"
                : "hover:ring-2 hover:ring-white/60"
        }`}
      >
        <PitchCard
          name={player.web_name}
          photoCode={player.code}
          team={player.team}
          marker={captain ? (props.tripleCaptain ? "3" : "C") : props.squad.vice === player.id ? "V" : undefined}
          incoming={props.incoming.has(player.id)}
          flag={flagged ? ((player.chance_of_playing_next_round ?? 0) >= 50 ? "doubt" : "out") : undefined}
          fixtures={[0, 1, 2].map((k) => upcoming[props.index + k] ?? [])}
          setPieces={setPieces(player)}
          left={`${props.near ? (near === undefined ? "<1" : near.toFixed(0)) : player.selected_by_percent.toFixed(0)}%`}
          price={`£${player.price.toFixed(1)}`}
          right={xp.toFixed(1)}
        />
      </button>
      {canSwap && (
        // A finger-sized corner around a smaller mark.
        <button
          type="button"
          data-swap
          onClick={() => props.onSwap(player.id)}
          aria-label={fill(
            swapping && selected ? PLANNER.swapCancel : partner ? PLANNER.swapWith : PLANNER.swapStart,
            { name: player.web_name },
          )}
          className="group/swap absolute -left-1 -top-1 size-11 p-1.5"
        >
          <span
            className={`pointer-events-none grid size-6 place-items-center rounded-full bg-ink/85 transition-colors group-hover/swap:bg-lime group-hover/swap:text-ink ${
              swapping ? "text-lime" : "text-chalk"
            }`}
          >
            {swapping && selected ? (
              <X size={14} strokeWidth={2.5} aria-hidden />
            ) : (
              <ArrowUpDown size={14} strokeWidth={2.25} aria-hidden />
            )}
          </span>
        </button>
      )}
    </div>
  );
}
