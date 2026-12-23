import type { Metadata } from "next";

import { PageMethod, PageHeader } from "@/components/page-header";
import { CARD_SIZE, SquadCard } from "@/components/squad-card";
import { setPieces } from "@/lib/set-pieces";
import { fill, PAGES } from "@/content/copy";
import { getEo, getPlayers } from "@/lib/data";
import { marginOfError, templateXI } from "@/lib/eo";
import type { EoPlayer, Player, Position } from "@/lib/types";
import { OWNERSHIP_VIEWS, ViewTabs } from "@/components/view-tabs";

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
  // Who managers picked to start, before automatic subs moved anyone who did
  // not play: the eleven they chose, not the eleven that happened to count.
  const starting = new Map(squad.map((id) => [id, stats.get(id)?.selected ?? stats.get(id)?.starting ?? 0]));
  const { starters, bench } = templateXI(squad, positions, starting);
  const captain = [...(band?.players ?? [])].sort((a, b) => b.captain - a.captain)[0];

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      {/* The note is the empty state below; above a filled pitch it is untrue. */}
      <PageHeader copy={PAGES.template} values={{ gameweek: eo.gameweek }} showNote={false} />
      <ViewTabs tabs={OWNERSHIP_VIEWS} active="/ownership/template" />

      {band && starters.length === 11 ? (
        <div className="mt-10 max-w-3xl">
          <div className="pitch rounded-t-md px-2 py-6 sm:py-8">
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
          <div className="rounded-b-md border border-t-0 border-line bg-ink-raised px-2 pt-2 pb-3">
            <div className="kicker mb-2 text-center">Bench</div>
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

      <PageMethod className="mt-10">
        {fill(PAGES.template.footnote, {
          sampled: (band?.sampled ?? 0).toLocaleString("en-GB"),
          margin: marginOfError(band?.sampled ?? 0).toFixed(1),
        })}
      </PageMethod>
    </div>
  );
}

function Card({ player, stat, captain }: { player: Player; stat: EoPlayer | undefined; captain: boolean }) {
  return (
    <div
      className={CARD_SIZE}
      title={`Owned by ${stat?.owned.toFixed(0) ?? "?"}% of the top 10k, started by ${stat?.starting.toFixed(0) ?? "?"}%, captained by ${stat?.captain.toFixed(0) ?? "?"}%`}
    >
      <SquadCard
        name={player.web_name}
        playerId={player.id}
        photoCode={player.code}
        team={player.team}
        marker={captain ? "C" : undefined}
        setPieces={setPieces(player)}
        footer={
          <>
            <span className="flex items-baseline justify-between gap-1">
              <span className="text-ink/70">EO</span>
              <span className="text-[0.75rem] font-bold">{stat ? `${stat.eo.toFixed(0)}%` : "—"}</span>
            </span>
            {stat && (
              <>
                <span className="flex justify-between gap-1 text-ink/70">
                  <span>Own</span>
                  <span>{stat.owned.toFixed(0)}%</span>
                </span>
                <span className="flex justify-between gap-1 text-ink/70">
                  <span>Cap</span>
                  <span>{stat.captain.toFixed(0)}%</span>
                </span>
              </>
            )}
          </>
        }
      />
    </div>
  );
}
