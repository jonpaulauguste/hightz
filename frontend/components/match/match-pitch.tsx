import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import type { LineupPlayer, LineupSide, Position } from "@/lib/types";

const LINES: Position[] = ["GKP", "DEF", "MID", "FWD"];

/**
 * Both predicted elevens on one pitch, facing each other.
 *
 * One set of markup, two orientations: on a phone the pitch runs top to
 * bottom with the home side at the top; from md up it turns on its side with
 * the home side on the left and the away side mirrored on the right, keepers
 * at the far ends. Each side is four lines of FPL positions, spread evenly.
 */
export function MatchPitch({ home, away }: { home: LineupSide; away: LineupSide }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-1 pb-2">
        <SideLabel side={home} />
        <SideLabel side={away} alignRight />
      </div>
      <div className="match-pitch rounded-lg">
        <div className="relative flex flex-col md:flex-row">
          <Half side={home} mirrored={false} />
          <Half side={away} mirrored />
        </div>
      </div>
    </div>
  );
}

function SideLabel({ side, alignRight = false }: { side: LineupSide; alignRight?: boolean }) {
  return (
    <div className={`flex items-center gap-2 ${alignRight ? "flex-row-reverse text-right" : ""}`}>
      <Badge teamCode={side.code} team={side.team} size={20} />
      <span className="font-semibold">{side.team}</span>
      <span className="font-mono text-xs text-faint">{side.shape}</span>
    </div>
  );
}

function Half({ side, mirrored }: { side: LineupSide; mirrored: boolean }) {
  return (
    <div
      className={`flex flex-1 gap-2 px-2 py-4 md:h-[30rem] md:px-3 md:py-3 ${
        mirrored ? "flex-col-reverse md:flex-row-reverse" : "flex-col md:flex-row"
      }`}
    >
      {LINES.map((position) => {
        const players = side.xi.filter((p) => p.position === position);
        return (
          <div
            key={position}
            className="flex flex-1 flex-row items-center justify-around gap-1 md:flex-col"
          >
            {players.map((player) => (
              <Marker key={player.id} player={player} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Nailed, likely, or in doubt: the ring colour, matching the legend. */
function ring(p: number): string {
  if (p >= 0.8) return "ring-white/60";
  if (p >= 0.5) return "ring-caution";
  return "ring-flare";
}

function Marker({ player }: { player: LineupPlayer }) {
  return (
    <PlayerLink
      id={player.id}
      plain
      className="group flex w-[3.6rem] flex-col items-center md:w-[5.5rem]"
      title={player.news || `${Math.round(player.p * 100)}% likely to start`}
    >
      <span className={`relative block size-9 overflow-hidden rounded-full bg-ink ring-2 md:size-11 ${ring(player.p)}`}>
        <PlayerPhoto playerCode={player.code} name={player.name} size={44} className="-mt-0.5" />
        {player.flag && (
          <span role="img" aria-label="Flagged" className="absolute right-0.5 top-0.5 size-2 rounded-full bg-flare ring-1 ring-ink" />
        )}
      </span>
      <span className="mt-1 max-w-full truncate rounded-sm bg-ink/80 px-1 text-[0.625rem] font-semibold decoration-lime/70 underline-offset-2 group-hover:underline md:text-xs">
        {player.name}
      </span>
      <span className="font-mono text-[0.5625rem] tabular-nums text-white/70">{Math.round(player.p * 100)}%</span>
    </PlayerLink>
  );
}
