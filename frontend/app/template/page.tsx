import type { Metadata } from "next";

import { PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { PageFootnote, PageHeader } from "@/components/page-header";
import { fill, PAGES } from "@/content/copy";
import { getEo, getPlayers } from "@/lib/data";
import { marginOfError, templateXI } from "@/lib/eo";
import type { EoPlayer, Player, Position } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.template.title,
  description: PAGES.template.description,
};

const ROWS: Position[] = ["GKP", "DEF", "MID", "FWD"];

/**
 * The elite template: the fifteen players the top 10k own most, the eleven
 * they start most, on a pitch. Static — it changes once a gameweek.
 */
export default function TemplatePage() {
  const eo = getEo();
  const band = eo.bands.find((b) => b.key === "top10k") ?? eo.bands[0];
  const players = new Map(getPlayers().map((p) => [p.id, p]));
  const stats = new Map((band?.players ?? []).map((p) => [p.id, p]));

  const squad = (band?.template ?? []).filter((id) => players.has(id));
  const positions = new Map(squad.map((id) => [id, players.get(id)!.position]));
  const starting = new Map(squad.map((id) => [id, stats.get(id)?.starting ?? 0]));
  const { starters, bench } = templateXI(squad, positions, starting);
  const captain = [...(band?.players ?? [])].sort((a, b) => b.captain - a.captain)[0];

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.template} values={{ gameweek: eo.gameweek }} />

      {band && starters.length === 11 ? (
        <div className="mt-10 max-w-3xl">
          <div className="pitch rounded-sm px-2 py-6 sm:py-8">
            <span aria-hidden className="pitch-box top-0 h-[14%] w-[44%]" />
            <div className="relative flex flex-col gap-4 sm:gap-6">
              {ROWS.map((position) => (
                <div key={position} className="flex justify-center gap-1.5 sm:gap-3">
                  {starters
                    .filter((id) => positions.get(id) === position)
                    .map((id) => (
                      <Card key={id} player={players.get(id)!} stat={stats.get(id)} captain={captain?.id === id} />
                    ))}
                </div>
              ))}
            </div>
          </div>
          <div className="border border-t-0 border-line bg-ink-raised px-2 pt-2 pb-3">
            <div className="kicker mb-2 text-center !text-[0.5625rem]">Bench</div>
            <div className="flex justify-center gap-1.5 sm:gap-3">
              {bench.map((id) => (
                <Card key={id} player={players.get(id)!} stat={stats.get(id)} captain={false} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-10 text-dim">{PAGES.template.note?.body}</p>
      )}

      <PageFootnote className="mt-10">
        {fill(PAGES.template.footnote, {
          sampled: (band?.sampled ?? 0).toLocaleString("en-GB"),
          margin: marginOfError(band?.sampled ?? 0).toFixed(1),
        })}
      </PageFootnote>
    </div>
  );
}

function Card({ player, stat, captain }: { player: Player; stat: EoPlayer | undefined; captain: boolean }) {
  return (
    <div
      className="relative flex w-[4.5rem] sm:w-[6.5rem] flex-col overflow-hidden border border-white/10 bg-ink/80"
      title={`Owned by ${stat?.owned.toFixed(0) ?? "?"}% of the top 10k, started by ${stat?.starting.toFixed(0) ?? "?"}%, captained by ${stat?.captain.toFixed(0) ?? "?"}%`}
    >
      {captain && (
        <span className="absolute left-1 top-1 z-10 flex size-5 items-center justify-center rounded-full bg-lime font-mono text-[0.625rem] font-bold text-ink">
          C
        </span>
      )}
      <div className="flex justify-center pt-2">
        <PlayerPhoto playerCode={player.code} name={player.web_name} size={52} />
      </div>
      <div className="truncate border-t border-white/10 bg-ink px-1 py-1 text-center text-[0.6875rem] font-semibold text-chalk">
        <PlayerLink id={player.id}>{player.web_name}</PlayerLink>
      </div>
      <div className="flex items-baseline justify-between gap-1 bg-ink px-1.5 pb-1 font-mono tabular-nums">
        <span className="text-[0.5625rem] text-faint">EO</span>
        <span className="text-sm font-bold text-lime">{stat ? `${stat.eo.toFixed(0)}%` : "—"}</span>
      </div>
      <div className="truncate bg-ink px-1.5 pb-1 font-mono text-[0.5rem] text-dim tabular-nums">
        {stat ? `${stat.owned.toFixed(0)}% own · ${stat.captain.toFixed(0)}% C` : ""}
      </div>
    </div>
  );
}
