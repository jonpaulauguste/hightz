import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { fill, PAGES, TRACK_RECORD } from "@/content/copy";
import { getTrackRecord } from "@/lib/data";
import { bestNaive, brierGain, headToHead, meanOf, share } from "@/lib/track-record";
import type { RecordSource, TrackRecord } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.trackRecord.title,
  description: PAGES.trackRecord.description,
};

const pct = (value: number) => `${Math.round(value * 100)}%`;
const points = (value: number | null | undefined) => (value === null || value === undefined ? "—" : value.toFixed(2));

/**
 * The track record: every finished gameweek, what the site picked and what it
 * scored. A server component: nothing here changes after the build.
 */
export default function TrackRecordPage() {
  const record = getTrackRecord();
  const weeks = record?.scout ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.trackRecord} values={{ weeks: weeks.length }} />

      {!record || weeks.length === 0 ? (
        <p className="mt-12 text-dim max-w-2xl">{TRACK_RECORD.empty}</p>
      ) : (
        <>
          <Headlines record={record} />
          <ScoutWeeks record={record} />
          <Armband record={record} />
          {record.minutes && <Minutes minutes={record.minutes} />}
          {record.price && <Price price={record.price} />}

          <section className="mt-16 border-t border-line-bright pt-6">
            <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{TRACK_RECORD.missesTitle}</h2>
            <ul className="mt-4 space-y-3 max-w-prose text-sm text-dim leading-relaxed">
              {TRACK_RECORD.misses.map((line) => (
                <li key={line.slice(0, 24)} className="border-l border-line-bright pl-4">
                  {line}
                </li>
              ))}
            </ul>
            {weeks.some((week) => week.source === "replay") && (
              <p className="mt-6 max-w-prose text-xs text-faint">{TRACK_RECORD.replayNote}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Headlines({ record }: { record: TrackRecord }) {
  const { summary } = record;
  const naive = meanOf(record.scout, bestNaive);
  const items = [
    {
      label: TRACK_RECORD.headline.scout,
      value: points(summary.scout),
      note: fill(TRACK_RECORD.headline.scoutNote, { naive: points(naive) }),
    },
    ...(summary.captainPoints !== undefined
      ? [
          {
            label: TRACK_RECORD.headline.captain,
            value: String(summary.captainPoints),
            note: fill(TRACK_RECORD.headline.captainNote, { crowd: summary.crowdPoints ?? "—" }),
          },
        ]
      : []),
    ...(record.minutes
      ? [
          {
            label: TRACK_RECORD.headline.minutes,
            value: `${brierGain(record.minutes)}%`,
            note: TRACK_RECORD.headline.minutesNote,
          },
        ]
      : []),
    ...(record.price
      ? [
          {
            label: TRACK_RECORD.headline.price,
            value: share(record.price.rise.caught, record.price.rise.moves),
            note: fill(TRACK_RECORD.headline.priceNote, {
              pressure: share(record.price.rise.caught_by_pressure, record.price.rise.moves),
            }),
          },
        ]
      : []),
  ];

  return (
    <dl className="mt-12 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-x-8 border-t border-line-bright">
      {items.map((item) => (
        <div key={item.label} className="py-5 border-b border-line">
          <dt className="kicker">{item.label}</dt>
          <dd className="mt-2 font-display text-4xl font-black tracking-[-0.04em] tabular-nums text-chalk">
            {item.value}
          </dd>
          <dd className="mt-1 text-sm text-dim">{item.note}</dd>
        </div>
      ))}
    </dl>
  );
}

function ScoutWeeks({ record }: { record: TrackRecord }) {
  const tally = headToHead(record.scout);
  return (
    <section className="mt-14">
      <SectionHead title={TRACK_RECORD.scoutTitle} blurb={fill(TRACK_RECORD.scoutBlurb, { shortlist: record.shortlist })} />
      <p className="mt-2 text-sm text-dim">{fill(TRACK_RECORD.scoutTally, tally)}</p>
      <div tabIndex={0} className="mt-4 overflow-x-auto max-w-4xl">
        <table className="w-full min-w-[36rem] border-collapse">
          <thead>
            <tr>
              <Th align="left">GW</Th>
              <Th>Scout</Th>
              <Th>Expected</Th>
              <Th>Top scorers</Th>
              <Th>Last season&apos;s</Th>
              <Th>Anyone</Th>
            </tr>
          </thead>
          <tbody>
            {record.scout.map((week) => {
              const naive = bestNaive(week);
              const won = naive !== null && week.scout > naive;
              return (
                <tr key={week.round}>
                  <Week round={week.round} source={week.source} />
                  <Td strong mark={won}>
                    {points(week.scout)}
                  </Td>
                  <Td>{points(week.scoutXp)}</Td>
                  <Td>{points(week.pointsSoFar)}</Td>
                  <Td>{points(week.lastSeason)}</Td>
                  <Td>{points(week.league)}</Td>
                </tr>
              );
            })}
            <tr>
              <td className="py-2 pr-4 font-mono text-xs text-faint">Mean</td>
              <Td strong>{points(record.summary.scout)}</Td>
              <Td>{points(record.summary.scoutXp)}</Td>
              <Td>{points(meanOf(record.scout, (w) => w.pointsSoFar))}</Td>
              <Td>{points(meanOf(record.scout, (w) => w.lastSeason))}</Td>
              <Td>{points(record.summary.league)}</Td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Armband({ record }: { record: TrackRecord }) {
  if (record.captain.length === 0) return null;
  return (
    <section className="mt-14">
      <SectionHead title={TRACK_RECORD.captainTitle} blurb={TRACK_RECORD.captainBlurb} />
      <div tabIndex={0} className="mt-4 overflow-x-auto max-w-4xl">
        <table className="w-full min-w-[30rem] border-collapse">
          <thead>
            <tr>
              <Th align="left">GW</Th>
              <Th align="left">Pick here</Th>
              <Th>Pts</Th>
              <Th align="left">Most captained</Th>
              <Th>Pts</Th>
            </tr>
          </thead>
          <tbody>
            {record.captain.map((week) => (
              <tr key={week.round}>
                <Week round={week.round} source={week.source} />
                <td className="py-2 px-2 border-b border-line text-sm">{week.pick}</td>
                <Td strong mark={week.crowdPoints !== null && week.pickPoints > week.crowdPoints}>
                  {week.pickPoints}
                </Td>
                <td className="py-2 px-2 border-b border-line text-sm text-dim">{week.crowd ?? "—"}</td>
                <Td>{week.crowdPoints ?? "—"}</Td>
              </tr>
            ))}
            <tr>
              <td className="py-2 pr-4 font-mono text-xs text-faint">Total</td>
              <td />
              <Td strong>{record.summary.captainPoints ?? "—"}</Td>
              <td />
              <Td strong>{record.summary.crowdPoints ?? "—"}</Td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Minutes({ minutes }: { minutes: NonNullable<TrackRecord["minutes"]> }) {
  return (
    <section className="mt-14">
      <SectionHead
        title={TRACK_RECORD.minutesTitle}
        blurb={fill(TRACK_RECORD.minutesBlurb, { rows: minutes.rows.toLocaleString("en-GB") })}
      />
      <ul className="mt-5 max-w-2xl space-y-3" aria-label={TRACK_RECORD.minutesTitle}>
        {minutes.calibration.map((bin) => (
          <li key={bin.predicted} className="grid grid-cols-[7rem_1fr_7rem] items-center gap-3 font-mono text-xs">
            <span className="text-dim">
              {TRACK_RECORD.minutesSaid} {pct(bin.predicted)}
            </span>
            {/* The bar is what happened; the tick is what was said. On the tick is honest. */}
            <span aria-hidden className="relative h-2 bg-line">
              <span className="absolute inset-y-0 left-0 bg-dim" style={{ width: pct(bin.observed) }} />
              <span className="absolute -inset-y-1 w-px bg-chalk" style={{ left: pct(bin.predicted) }} />
            </span>
            <span className="text-chalk text-right tabular-nums">
              {pct(bin.observed)} <span className="text-faint">· {bin.n.toLocaleString("en-GB")}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-faint">
        {TRACK_RECORD.minutesHappened}: bar. {TRACK_RECORD.minutesSaid}: tick.
      </p>
    </section>
  );
}

function Price({ price }: { price: NonNullable<TrackRecord["price"]> }) {
  const sides = [
    { label: "Rises", side: price.rise },
    { label: "Falls", side: price.fall },
  ];
  return (
    <section className="mt-14">
      <SectionHead title={TRACK_RECORD.priceTitle} blurb={fill(TRACK_RECORD.priceBlurb, { nights: price.nights, top: price.top })} />
      <div tabIndex={0} className="mt-4 overflow-x-auto max-w-2xl">
        <table className="w-full min-w-[26rem] border-collapse">
          <thead>
            <tr>
              <Th align="left">Move</Th>
              <Th>Happened</Th>
              <Th>Named here</Th>
              <Th>By pressure</Th>
            </tr>
          </thead>
          <tbody>
            {sides.map(({ label, side }) => (
              <tr key={label}>
                <td className="py-2 pr-4 border-b border-line text-sm">{label}</td>
                <Td>{side.moves}</Td>
                <Td strong>
                  {side.caught} <span className="text-faint font-normal">({share(side.caught, side.moves)})</span>
                </Td>
                <Td>
                  {side.caught_by_pressure}{" "}
                  <span className="text-faint">({share(side.caught_by_pressure, side.moves)})</span>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SectionHead({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{title}</h2>
      <p className="text-sm text-dim max-w-2xl">{blurb}</p>
    </div>
  );
}

function Week({ round, source }: { round: number; source: RecordSource }) {
  return (
    <td className="py-2 pr-4 border-b border-line font-mono text-xs text-faint whitespace-nowrap">
      {round}
      {source === "replay" && <span className="ml-2 text-[0.625rem] uppercase tracking-wider">{TRACK_RECORD.replay}</span>}
    </td>
  );
}

function Th({ children, align = "right" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th
      scope="col"
      className={`${align === "left" ? "text-left" : "text-right"} py-2 px-2 first:pl-0 border-b border-line whitespace-nowrap`}
    >
      <span className="kicker">{children}</span>
    </th>
  );
}

/** `mark` underlines a week the pick won, so wins read without colour. */
function Td({ children, strong = false, mark = false }: { children: React.ReactNode; strong?: boolean; mark?: boolean }) {
  return (
    <td
      className={`text-right py-2 px-2 border-b border-line font-mono text-sm tabular-nums whitespace-nowrap ${
        strong ? "text-chalk font-bold" : "text-dim"
      } ${mark ? "underline decoration-rise decoration-2 underline-offset-4" : ""}`}
    >
      {children}
    </td>
  );
}
