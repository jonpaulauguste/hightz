"use client";

import { useRef } from "react";

import { LARGE_CARD_INSET, LARGE_CARD_ROW, LARGE_CARD_SIZE, SquadCard } from "@/components/squad-card";
import { setPieces } from "@/lib/set-pieces";
import { layout, POSITIONS, type Squad, type Tile } from "@/lib/squad";
import type { Player, Position, TickerCell } from "@/lib/types";
import { useFlip } from "@/lib/use-flip";

export type Selection =
  | { kind: "player"; id: number }
  | { kind: "slot"; position: Position; index: number }
  | null;

interface PitchProps {
  squad: Squad;
  byId: Map<number, Player>;
  /** Index into each player's projection and fixture lists. */
  index: number;
  fixturesByTeam: Record<string, TickerCell[][]>;
  selection: Selection;
  /** Ids bought this gameweek, marked on their shirts. */
  incoming: Set<number>;
  tripleCaptain: boolean;
  /** Ownership among managers near your rank, when a team has been loaded. */
  near: { label: string; owned: Record<number, number> } | null;
  onPlayer: (id: number) => void;
  onSlot: (position: Position, index: number) => void;
}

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

  return (
    // On phones the pitch runs to the screen's edges (undoing the page's px-4),
    // since every pixel of width goes into the cards.
    <div ref={container} className="@container -mx-4 sm:mx-0">
      <div className={`pitch isolate py-4 sm:rounded-lg @lg:py-6 ${LARGE_CARD_INSET}`}>
        <span aria-hidden className="pitch-box top-0 h-[14%] w-[44%]" />
        <span aria-hidden className="pitch-box top-0 h-[6%] w-[20%]" />
        {/* Above the centre circle and halfway line, which would cross faces. */}
        <div className="relative z-10 flex flex-col gap-3 @lg:gap-5">
          {rows.map((position) => (
            <div key={position} className={LARGE_CARD_ROW}>
              {pitch[position].map((tile) => (
                <TileCard key={`${tile.position}-${tile.index}`} tile={tile} {...props} />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className={`border border-t-0 border-line bg-ink-raised pt-2 pb-3 max-sm:border-x-0 ${LARGE_CARD_INSET}`}>
        <div className="kicker mb-2 text-center">Bench</div>
        <div className={LARGE_CARD_ROW}>
          {bench.map((tile, at) => (
            <div key={`${tile.position}-${tile.index}`} className="flex flex-col items-center gap-1">
              {/* Keeper, then subs 1-3 in the order they come on. */}
              <span className="font-mono text-2xs text-faint">{at === 0 ? "GK" : at}</span>
              <TileCard tile={tile} {...props} />
            </div>
          ))}
        </div>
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
        className={`grid ${LARGE_CARD_SIZE} rounded-md border border-dashed transition-colors ${
          selected ? "border-lime text-lime bg-ink/60" : "border-white/20 text-white/50 hover:border-lime hover:text-lime"
        }`}
      >
        {/* An unseen card holds the slot at exactly a filled card's height.
            -m-px: the dashed border must not add to it. */}
        <span aria-hidden className="invisible col-start-1 row-start-1 -m-px block min-w-0">
          <SquadCard
            large
            name="-"
            photoCode={0}
            team=""
            fixtures={[[], [], []]}
            footer={<CardFooter owned="-" xp="-" near={props.near ? "-" : undefined} />}
          />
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
  const selected = props.selection?.kind === "player" && props.selection.id === player.id;
  const captain = props.squad.captain === player.id;
  const xp = player.proj?.[props.index] ?? 0;
  const flagged = player.status !== "a";
  const near = props.near ? props.near.owned[player.id] : undefined;
  const ownership = `Owned by ${player.selected_by_percent.toFixed(1)}% of all managers${
    props.near ? `, ${near === undefined ? "under 1%" : `${near.toFixed(0)}%`} of managers ranked ${props.near.label}` : ""
  }`;

  const upcoming = props.fixturesByTeam[player.team] ?? [];

  return (
    <button
      type="button"
      onClick={() => props.onPlayer(player.id)}
      aria-pressed={selected}
      data-flip={player.id}
      title={[flagged && player.news ? player.news : "", ownership].filter(Boolean).join(" · ")}
      className={`${LARGE_CARD_SIZE} rounded-md transition-shadow ${
        selected ? "ring-2 ring-lime" : "hover:ring-2 hover:ring-white/60"
      }`}
    >
      <SquadCard
        large
        name={player.web_name}
        photoCode={player.code}
        team={player.team}
        marker={captain ? (props.tripleCaptain ? "3" : "C") : props.squad.vice === player.id ? "V" : undefined}
        corner={props.incoming.has(player.id) ? "IN" : undefined}
        flag={flagged ? ((player.chance_of_playing_next_round ?? 0) >= 50 ? "doubt" : "out") : undefined}
        fixtures={[0, 1, 2].map((k) => upcoming[props.index + k] ?? [])}
        setPieces={setPieces(player)}
        footer={
          <CardFooter
            owned={player.selected_by_percent.toFixed(0)}
            xp={xp.toFixed(1)}
            near={props.near ? (near === undefined ? "<1" : near.toFixed(0)) : undefined}
          />
        }
      />
    </button>
  );
}

/** Ownership and projection, with ownership near your rank beneath once a team is loaded. */
function CardFooter({ owned, xp, near }: { owned: string; xp: string; near?: string }) {
  return (
    <>
      <span className="flex items-baseline justify-between gap-1">
        <span className="text-ink/70">{owned}%</span>
        <span className="font-bold @lg:text-xs @2xl:text-sm">{xp}</span>
      </span>
      {near !== undefined && (
        <span className="block truncate text-2xs text-ink/70">
          {near}% near<span className="hidden @lg:inline"> you</span>
        </span>
      )}
    </>
  );
}
