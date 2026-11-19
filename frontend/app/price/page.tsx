import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader } from "@/components/page-header";
import { PlayerLink } from "@/components/player-link";

import { longDate, time, ukZoneLabel } from "@/lib/format";
import { gameweeksPlayed, getPriceWatch } from "@/lib/data";
import type { Mover } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.price.title,
  description: PAGES.price.description,
};

export default function PricePage() {
  const watch = getPriceWatch();

  // Each player goes one way: by ownership, or by transfers when ownership
  // has not moved. Filtering on either would put some players in both tables.
  const direction = (m: Mover) => Math.sign(m.ownership_delta) || Math.sign(m.net_transfer_delta);

  const risers = watch.movers
    .filter((m) => direction(m) > 0)
    .sort((a, b) => b.ownership_delta - a.ownership_delta || b.net_transfer_delta - a.net_transfer_delta)
    .slice(0, 20);

  const fallers = watch.movers
    .filter((m) => direction(m) < 0)
    .sort((a, b) => a.ownership_delta - b.ownership_delta || a.net_transfer_delta - b.net_transfer_delta)
    .slice(0, 20);

  const hasMovement = risers.length > 0 || fallers.length > 0;

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.price} />


      <div className="mt-10 rule pt-4 flex flex-wrap gap-x-10 gap-y-3">
        <Meta label="Samples" value={String(watch.snapshots)} />
        <Meta label="Window" value={`${watch.window_hours}h`} />
        {watch.window_to && (
          <Meta
            label="Latest"
            value={`${time(watch.window_to)} ${ukZoneLabel(watch.window_to)}`}
          />
        )}
        <Meta label="Transfer data" value={watch.has_transfer_data ? "Live" : "Not yet"} />
      </div>

      {hasMovement ? (
        <div className="mt-12 grid lg:grid-cols-2 gap-x-12 gap-y-10">
          <MoverTable title="Gaining owners" movers={risers} direction="up" />
          <MoverTable title="Losing owners" movers={fallers} direction="down" />
        </div>
      ) : (
        <EmptyState
          snapshots={watch.snapshots}
          generatedAt={watch.generated_at}
          windowHours={watch.window_hours}
          preseason={gameweeksPlayed() === 0}
        />
      )}
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className="mt-1 font-mono text-sm tabular-nums">{value}</div>
    </div>
  );
}

/**
 * The empty state carries as much weight as the populated one here.
 *
 * Pre-season this page genuinely has nothing to show, and a blank panel would
 * read as broken. Explaining exactly why, and when it changes, is more useful
 * than inventing a number.
 */
function EmptyState({
  snapshots,
  generatedAt,
  windowHours,
  preseason,
}: {
  snapshots: number;
  generatedAt: string;
  windowHours: number;
  preseason: boolean;
}) {
  return (
    <div className="mt-12 border-l-2 border-line-bright pl-4 max-w-2xl">
      <p className="text-chalk font-semibold">Nobody has moved.</p>
      <p className="mt-2 text-sm text-dim leading-relaxed">
        {preseason
          ? "Transfers only count once Gameweek 1 is open. The sampler is already running, so the history will be here when it matters."
          : `No ownership shift of 0.1% or more across ${snapshots} ${snapshots === 1 ? "sample" : "samples"} in the last ${windowHours} hours.`}
      </p>
      <p className="mt-4 font-mono text-xs text-faint">
        Last checked {longDate(generatedAt)} {time(generatedAt)} {ukZoneLabel(generatedAt)}
      </p>
    </div>
  );
}

function MoverTable({
  title,
  movers,
  direction,
}: {
  title: string;
  movers: Mover[];
  direction: "up" | "down";
}) {
  const accent = direction === "up" ? "text-rise" : "text-flare";

  return (
    <section>
      <h2 className="kicker">{title}</h2>
      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr>
            <th scope="col" className="text-left py-2 border-b border-line">
              <span className="kicker">Player</span>
            </th>
            <th scope="col" className="text-right py-2 border-b border-line">
              <span className="kicker">Own</span>
            </th>
            <th scope="col" className="text-right py-2 border-b border-line">
              <span className="kicker">Δ Own</span>
            </th>
            <th scope="col" className="text-right py-2 border-b border-line">
              <span className="kicker">Net/hr</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {movers.map((m) => (
            <tr key={m.id} className="hover:bg-ink-raised transition-colors">
              <th scope="row" className="text-left py-2 border-b border-line">
                <PlayerLink id={m.id} className="font-display font-semibold text-sm tracking-tight">
                  {m.web_name}
                </PlayerLink>
                <span className="ml-2 font-mono text-[0.625rem] text-faint">
                  {m.team} · {m.position} · £{m.price.toFixed(1)}
                </span>
              </th>
              <td className="text-right py-2 border-b border-line font-mono text-sm tabular-nums text-dim">
                {m.ownership.toFixed(1)}%
              </td>
              <td
                className={`text-right py-2 border-b border-line font-mono text-sm tabular-nums font-bold ${accent}`}
              >
                {m.ownership_delta > 0 ? "+" : ""}
                {m.ownership_delta.toFixed(2)}
              </td>
              <td className="text-right py-2 border-b border-line font-mono text-sm tabular-nums text-dim">
                {m.transfers_per_hour === 0
                  ? "—"
                  : Math.round(m.transfers_per_hour).toLocaleString("en-GB")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
