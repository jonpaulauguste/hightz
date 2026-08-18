import type { Metadata } from "next";

import { longDate, time, ukZoneLabel } from "@/lib/format";
import { getPriceWatch } from "@/lib/data";
import type { Mover } from "@/lib/types";

export const metadata: Metadata = {
  title: "Price watch — Hightz",
  description:
    "Which Fantasy Premier League players are gaining and losing owners, sampled every three hours.",
};

export default function PricePage() {
  const watch = getPriceWatch();

  const risers = watch.movers
    .filter((m) => m.ownership_delta > 0 || m.net_transfer_delta > 0)
    .sort((a, b) => b.ownership_delta - a.ownership_delta || b.net_transfer_delta - a.net_transfer_delta)
    .slice(0, 20);

  const fallers = watch.movers
    .filter((m) => m.ownership_delta < 0 || m.net_transfer_delta < 0)
    .sort((a, b) => a.ownership_delta - b.ownership_delta || a.net_transfer_delta - b.net_transfer_delta)
    .slice(0, 20);

  const hasMovement = risers.length > 0 || fallers.length > 0;

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <header className="max-w-3xl">
        <div className="kicker">Price watch</div>
        <h1 className="mt-4 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
          Who is moving.
        </h1>
        <p className="mt-6 text-lg text-dim leading-relaxed">
          FPL changes prices once a day, overnight, driven by how many managers are
          buying and selling. The game never publishes the history of those numbers, so
          Hightz samples them every three hours and keeps the record.
        </p>
      </header>

      {/* Say plainly what this is and is not. An overconfident price predictor
          is the fastest way to lose a reader's trust. */}
      <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
        <span className="text-chalk font-semibold">This is pressure, not a prediction.</span>{" "}
        FPL has never published the thresholds that trigger a change, and they shift with
        ownership. Treat a player near the top as at risk tonight, not certain to move.
      </p>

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
        <EmptyState snapshots={watch.snapshots} generatedAt={watch.generated_at} />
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
function EmptyState({ snapshots, generatedAt }: { snapshots: number; generatedAt: string }) {
  return (
    <div className="mt-12 border border-line-bright p-6 sm:p-10 max-w-3xl">
      <div className="figure text-[clamp(2rem,6vw,3.5rem)] text-line-bright">NOTHING YET</div>

      <div className="mt-8 space-y-4 text-dim leading-relaxed max-w-2xl">
        <p>
          <span className="text-chalk font-semibold">No one has moved.</span> Across{" "}
          {snapshots} {snapshots === 1 ? "sample" : "samples"} so far, not a single player&apos;s
          ownership has shifted by even a tenth of a percent.
        </p>
        <p>
          That is expected right now. Transfer counts only tick over once a gameweek is
          open, and ownership barely drifts while the game is still in pre-season. The
          numbers behind this page do not exist yet.
        </p>
        <p className="text-chalk">
          It fills itself in from Gameweek 1. The sampler is already running every three
          hours, so by the time transfers matter the history will be there.
        </p>
      </div>

      <p className="mt-8 pt-6 rule font-mono text-xs text-faint">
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
  const accent = direction === "up" ? "text-fdr-1" : "text-flare";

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
                <span className="font-display font-semibold text-sm tracking-tight">
                  {m.web_name}
                </span>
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
