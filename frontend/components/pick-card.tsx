import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { clubColours } from "@/lib/club-colours";

/**
 * The shared shell of a ranked player card: club stripe, rank, photo, name,
 * the club · position · price · ownership line, and expected points. The
 * Scout and the captain page fill the body differently but should never
 * drift apart in how a player is introduced.
 */
export function PickCard({
  as: Tag = "article",
  rank,
  leader = false,
  id,
  name,
  code,
  team,
  teamCode,
  position,
  price,
  ownership,
  xp,
  large = false,
  nameExtra,
  belowMeta,
  xpExtra,
  children,
}: {
  as?: "article" | "li";
  rank: number;
  /** Lights the rank, for the top pick. */
  leader?: boolean;
  id: number;
  name: string;
  code: number;
  team: string;
  teamCode: number | null;
  position: string;
  price: number;
  ownership: number;
  xp: number;
  large?: boolean;
  nameExtra?: React.ReactNode;
  belowMeta?: React.ReactNode;
  xpExtra?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Tag className="relative flex flex-col overflow-hidden rounded-lg bg-ink-raised border border-line hover:border-line-bright transition-colors">
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ background: clubColours(team).primary }}
      />

      <div className="flex items-start gap-3 p-4 pl-5">
        <span className={`font-mono text-xs tabular-nums pt-1 w-4 ${leader ? "text-lime" : "text-faint"}`}>
          {rank}
        </span>
        <PlayerPhoto playerCode={code} name={name} size={large ? 44 : 40} />

        <div className="min-w-0 flex-1">
          <h3 className={`font-display font-semibold tracking-tight truncate ${large ? "text-lg" : ""}`}>
            <PlayerLink id={id}>{name}</PlayerLink>
            {nameExtra}
          </h3>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
            <Badge teamCode={teamCode} team={team} size={12} />
            {team} · {position} · £{price.toFixed(1)}m · {ownership.toFixed(1)}%
          </div>
          {belowMeta}
        </div>

        <div className="text-right shrink-0">
          <div className="font-mono text-2xl font-bold tabular-nums text-lime leading-none">
            {xp.toFixed(1)}
          </div>
          <div className="kicker mt-1 !text-[0.5625rem]">xPts</div>
          {xpExtra}
        </div>
      </div>

      {children}
    </Tag>
  );
}
