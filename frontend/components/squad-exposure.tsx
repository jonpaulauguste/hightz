import { Badge } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { OWNERSHIP } from "@/content/copy";
import type { SquadRow } from "@/lib/eo";
import type { EoPlayerInfo } from "@/lib/types";

/** How you have a player, from his multiplier as a percentage. */
export function youMark(mine: number): string {
  if (mine === 0) return "Bench";
  if (mine >= 300) return "TC";
  return mine === 200 ? "C" : "✓";
}

/** Your net exposure: what you have of him, less what the band has. */
export function Net({ value }: { value: number }) {
  const rounded = Math.round(value);
  const tone = rounded > 0 ? "text-rise" : rounded < 0 ? "text-flare" : "text-dim";
  return (
    <span className={`font-mono font-bold tabular-nums ${tone}`}>
      {rounded > 0 ? "+" : rounded < 0 ? "−" : ""}
      {Math.abs(rounded)}
    </span>
  );
}

const CELL = "border-b border-line py-2 pl-3 text-right font-mono text-sm tabular-nums whitespace-nowrap";

/** Every player in your team, with what the managers around you have of him. */
export function SquadExposure({
  starters,
  bench,
  byId,
  eoLabel,
}: {
  starters: SquadRow[];
  bench: SquadRow[];
  byId: Map<number, EoPlayerInfo>;
  /** "GW19 EO": which gameweek the numbers belong to. */
  eoLabel: string;
}) {
  const row = (r: SquadRow) => {
    const player = byId.get(r.id);
    const sampled = r.ownedShare !== null;
    return (
      <tr key={r.id} className="hover:bg-ink-raised transition-colors">
        <th scope="row" className="w-full max-w-0 border-b border-line py-2 text-left">
          <span className="flex min-w-0 items-center gap-2">
            <Badge teamCode={player?.teamCode} team={player?.team ?? ""} size={14} />
            <PlayerLink id={r.id} className="truncate font-display text-sm font-semibold tracking-tight">
              {player?.name ?? `#${r.id}`}
            </PlayerLink>
            <span className="hidden font-mono text-2xs font-normal text-faint sm:inline">
              {player?.team} · {player?.position}
            </span>
          </span>
        </th>
        <td className={`${CELL} text-dim`}>{sampled ? `${r.ownedShare!.toFixed(0)}%` : "<1%"}</td>
        <td className={`${CELL} font-bold`}>{sampled ? `${r.eo.toFixed(0)}%` : "<1%"}</td>
        <td className={`${CELL} ${r.mine === 0 ? "text-caution" : "text-chalk"}`}>{youMark(r.mine)}</td>
        <td className={CELL}>
          <Net value={r.net} />
        </td>
      </tr>
    );
  };

  return (
    <table className="mt-5 w-full max-w-3xl border-collapse">
      <thead>
        <tr>
          {["Player", "Owned", eoLabel, "You", "Net"].map((label, i) => (
            <th
              key={label}
              scope="col"
              className={`border-b border-line py-2 whitespace-nowrap ${i === 0 ? "text-left" : "pl-3 text-right"}`}
            >
              <span className="kicker">{label}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{starters.map(row)}</tbody>
      {bench.length > 0 && (
        <tbody>
          <tr>
            <td colSpan={5} className="border-b border-line pt-5 pb-2">
              <span className="kicker">{OWNERSHIP.bench}</span>
            </td>
          </tr>
          {bench.map(row)}
        </tbody>
      )}
    </table>
  );
}
