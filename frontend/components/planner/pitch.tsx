"use client";

import { PlayerPhoto } from "@/components/crest";
import { layout, POSITIONS, type Squad, type Tile } from "@/lib/squad";
import type { Player, Position, TickerCell } from "@/lib/types";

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

  return (
    <div>
      <div className="pitch rounded-sm px-2 py-5 sm:py-7">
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
        <div className="kicker mb-2 text-center !text-[0.5625rem]">Bench</div>
        <div className="flex justify-center gap-1.5 sm:gap-3">
          {bench.map((tile) => (
            <TileCard key={`${tile.position}-${tile.index}`} tile={tile} {...props} />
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
        className={`flex h-[7.25rem] w-[4.5rem] sm:h-[8rem] sm:w-[6.5rem] flex-col items-center justify-center gap-1 border border-dashed transition-colors ${
          selected ? "border-lime text-lime bg-ink/60" : "border-white/20 text-white/50 hover:border-lime hover:text-lime"
        }`}
      >
        <span aria-hidden className="text-xl leading-none">+</span>
        <span className="font-mono text-[0.5625rem]">{tile.position}</span>
      </button>
    );
  }

  return <PlayerCard player={player} {...props} />;
}

function PlayerCard({ player, ...props }: PitchProps & { player: Player }) {
  const selected = props.selection?.kind === "player" && props.selection.id === player.id;
  const captain = props.squad.captain === player.id;
  const fixtures = props.fixturesByTeam[player.team]?.[props.index] ?? [];
  const xp = player.proj?.[props.index] ?? 0;
  const flagged = player.status !== "a";
  const near = props.near ? props.near.owned[player.id] : undefined;
  const ownership = `Owned by ${player.selected_by_percent.toFixed(1)}% of all managers${
    props.near ? `, ${near === undefined ? "under 1%" : `${near.toFixed(0)}%`} of managers ranked ${props.near.label}` : ""
  }`;

  return (
    <button
      type="button"
      onClick={() => props.onPlayer(player.id)}
      aria-pressed={selected}
      title={[flagged && player.news ? player.news : "", ownership].filter(Boolean).join(" · ")}
      className={`relative flex w-[4.5rem] sm:w-[6.5rem] flex-col items-stretch overflow-hidden border text-left transition-colors ${
        selected ? "border-lime ring-1 ring-lime" : "border-white/10 hover:border-white/40"
      } bg-ink/80`}
    >
      {captain && (
        <span
          className="absolute left-1 top-1 z-10 flex size-5 items-center justify-center rounded-full bg-lime font-mono text-[0.625rem] font-bold text-ink"
          aria-label={props.tripleCaptain ? "Triple captain" : "Captain"}
        >
          {props.tripleCaptain ? "3" : "C"}
        </span>
      )}
      {props.incoming.has(player.id) && (
        <span className="absolute right-1 top-1 z-10 bg-lime px-1 font-mono text-[0.5625rem] font-bold text-ink">
          IN
        </span>
      )}
      {flagged && (
        <span
          aria-label="Flagged"
          className={`absolute right-1 top-7 z-10 size-2 rounded-full ${
            (player.chance_of_playing_next_round ?? 0) >= 50 ? "bg-fdr-4" : "bg-flare"
          }`}
        />
      )}

      <div className="flex justify-center pt-2">
        <PlayerPhoto playerCode={player.code} name={player.web_name} size={52} />
      </div>
      <div className="truncate border-t border-white/10 bg-ink px-1 py-1 text-center text-[0.6875rem] font-semibold text-chalk">
        {player.web_name}
      </div>
      <div className="flex items-center justify-between gap-1 bg-ink px-1.5 pb-0.5 font-mono text-[0.5625rem] tabular-nums">
        <span className="truncate text-dim">
          {fixtures.length === 0
            ? "—"
            : fixtures
                .map((f) => (f.isHome ? f.opponent.toUpperCase() : f.opponent.toLowerCase()))
                .join(" ")}
        </span>
        <span className="font-bold text-lime">{xp.toFixed(1)}</span>
      </div>
      <div className="truncate bg-ink px-1.5 pb-1 font-mono text-[0.5rem] tabular-nums text-faint">
        {player.selected_by_percent.toFixed(0)}%
        {props.near && <span className="text-dim"> · {near === undefined ? "<1" : near.toFixed(0)}% near</span>}
      </div>
    </button>
  );
}
