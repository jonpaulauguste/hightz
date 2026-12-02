import type { Metadata } from "next";

import { PAGES } from "@/content/copy";
import { PageHeader, PageMethod } from "@/components/page-header";
import { PlayerLink } from "@/components/player-link";

import { longDate, time, ukZoneLabel } from "@/lib/format";
import { gameweeksPlayed, getPriceWatch } from "@/lib/data";
import type { ForecastSide, Mover, PriceForecast } from "@/lib/types";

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
  const forecast = watch.forecast && "rise" in watch.forecast ? (watch.forecast as PriceForecast) : null;

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.price} />


      {forecast && <Forecast forecast={forecast} />}

      <h2 className="mt-14 font-display text-2xl font-black tracking-[-0.02em]">The last 24 hours</h2>
      <div className="mt-4 rule pt-4 flex flex-wrap gap-x-10 gap-y-3">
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

      <PageMethod note={PAGES.price.note} />
    </div>
  );
}

/**
 * Tonight's likeliest risers and fallers, with the record that says how far to
 * trust the list. Chances are the measured hit rate of each probability band
 * rather than the model's own probability, which runs high (Experiment 10).
 */
function Forecast({ forecast }: { forecast: PriceForecast }) {
  return (
    <section className="mt-10" aria-labelledby="forecast">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="forecast" className="font-display text-2xl font-black tracking-[-0.02em]">
          Tonight
        </h2>
        <p className="font-mono text-xs text-faint">
          As of {time(forecast.as_of)} {ukZoneLabel(forecast.as_of)} · changes land around 01:30 UK
        </p>
      </div>
      <div className="mt-4 grid lg:grid-cols-2 gap-x-12 gap-y-10">
        <ForecastList title="Likely to rise" side={forecast.rise} nights={forecast.nights_tested} top={forecast.top} up />
        <ForecastList title="Likely to fall" side={forecast.fall} nights={forecast.nights_tested} top={forecast.top} />
      </div>
    </section>
  );
}

function chance(observed: number | null): string {
  if (observed === null) return "—";
  const inN = Math.round(1 / Math.max(observed, 0.01));
  return inN <= 1 ? "Very likely" : `About 1 in ${inN}`;
}

function ForecastList({
  title,
  side,
  nights,
  top,
  up = false,
}: {
  title: string;
  side: ForecastSide;
  nights: number;
  top: number;
  up?: boolean;
}) {
  const accent = up ? "text-rise" : "text-flare";
  const share = side.moves > 0 ? Math.round((100 * side.caught) / side.moves) : 0;
  const pressure = side.moves > 0 ? Math.round((100 * side.caught_by_pressure) / side.moves) : 0;

  return (
    <div>
      <h3 className="kicker">{title}</h3>
      {side.players.length === 0 ? (
        <p className="mt-3 text-sm text-dim">Nobody is close tonight.</p>
      ) : (
        <ul className="mt-3">
          {side.players.map((p) => (
            <li key={p.id} className="flex items-baseline justify-between gap-3 py-2 border-b border-line">
              <span className="min-w-0">
                <PlayerLink id={p.id} className="font-display font-semibold text-sm tracking-tight">
                  {p.web_name}
                </PlayerLink>
                <span className="ml-2 font-mono text-[0.625rem] text-faint">
                  {p.team} · {p.position} · £{p.price.toFixed(1)}
                </span>
              </span>
              <span className={`shrink-0 font-mono text-sm tabular-nums ${accent}`}>{chance(p.observed)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-faint leading-relaxed">
        Over the last {nights} nights, a list of {top} like this named {side.caught} of the {side.moves}{" "}
        {up ? "rises" : "falls"} ({share}%). Ranking by transfers alone named {side.caught_by_pressure} ({pressure}%).
      </p>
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

/** Says why the page is empty and when that changes, rather than looking broken. */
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
