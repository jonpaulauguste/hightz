"use client";

import { useRef } from "react";

import { CARD_SIZE, SquadCard } from "@/components/squad-card";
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
    <div ref={container}>
      <div className="pitch rounded-lg px-2 py-5 sm:py-7">
        <span aria-hidden className="pitch-box top-0 h-[14%] w-[44%]" />
        <span aria-hidden className="pitch-box top-0 h-[6%] w-[20%]" />
        <div className="relative flex flex-col gap-3 sm:gap-5">
          {rows.map((position) => (
            <div key={position} className="flex justify-center gap-1.5 sm:gap-3">
              {pitch[position].map((tile) => (
                <TileCard key={`${tile.position}-${tile.index}`} tile={tile} {...props} />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="border border-t-0 border-line bg-ink-raised px-2 pt-2 pb-3">
        <div className="kicker mb-2 text-center">Bench</div>
        <div className="flex justify-center gap-1.5 sm:gap-3">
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
        className={`flex h-[8.25rem] ${CARD_SIZE} sm:h-[8.75rem] flex-col items-center justify-center gap-1 rounded-md border border-dashed transition-colors ${
          selected ? "border-lime text-lime bg-ink/60" : "border-white/20 text-white/50 hover:border-lime hover:text-lime"
        }`}
      >
        <span aria-hidden className="text-xl leading-none">+</span>
        <span className="font-mono text-2xs">{tile.position}</span>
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
      className={`${CARD_SIZE} rounded-md transition-shadow ${
        selected ? "ring-2 ring-lime" : "hover:ring-2 hover:ring-white/60"
      }`}
    >
      <SquadCard
        name={player.web_name}
        photoCode={player.code}
        team={player.team}
        marker={captain ? (props.tripleCaptain ? "3" : "C") : props.squad.vice === player.id ? "V" : undefined}
        corner={props.incoming.has(player.id) ? "IN" : undefined}
        flag={flagged ? ((player.chance_of_playing_next_round ?? 0) >= 50 ? "doubt" : "out") : undefined}
        fixtures={[0, 1, 2].map((k) => upcoming[props.index + k] ?? [])}
        setPieces={setPieces(player)}
        footer={
          <>
            <span className="flex items-center justify-between gap-1">
              <span className="text-ink/70">{player.selected_by_percent.toFixed(0)}%</span>
              <span className="font-bold">{xp.toFixed(1)}</span>
            </span>
            {props.near && (
              <span className="block truncate text-2xs text-ink/70">
                {near === undefined ? "<1" : near.toFixed(0)}% near<span className="hidden sm:inline"> you</span>
              </span>
            )}
          </>
        }
      />
    </button>
  );
}
