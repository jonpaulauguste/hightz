import type { Metadata } from "next";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PageFootnote, PageHeader } from "@/components/page-header";
import { PlayerLink } from "@/components/player-link";
import { CAPTAIN, fill, PAGES } from "@/content/copy";
import { evidenceValues, outcomes, pct, recordTotals } from "@/lib/captain";
import { clubColours } from "@/lib/club-colours";
import { getCaptain } from "@/lib/data";
import { fdrStyle } from "@/lib/fdr";
import type { CaptainOption, CaptainWeek } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.captain.title,
  description: PAGES.captain.description,
};

/** Options given the full treatment; the rest are a table. */
const FEATURED = 5;

/**
 * Captaincy. A server component end to end: nothing on it changes after the
 * page is built, so none of it needs to ship as JavaScript.
 */
export default function CaptainPage() {
  const captain = getCaptain();
  const values = evidenceValues(captain.evidence, captain.haulLine);
  const featured = captain.options.slice(0, FEATURED);
  const more = captain.options.slice(FEATURED);

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.captain} values={{ gameweek: captain.gameweek ?? "—" }} />

      {featured.length === 0 ? (
        <p className="mt-12 text-dim max-w-2xl">{CAPTAIN.empty}</p>
      ) : (
        <>
          <section className="mt-12">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{CAPTAIN.top}</h2>
              <p className="text-sm text-dim">{CAPTAIN.topBlurb}</p>
            </div>
            <Legend className="mt-4" haul={captain.haulLine} />
            <ol className="mt-5 grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
              {featured.map((option, index) => (
                <OptionCard key={option.id} option={option} rank={index + 1} haul={captain.haulLine} />
              ))}
            </ol>
          </section>

          {more.length > 0 && (
            <section className="mt-14">
              <h2 className="kicker">{CAPTAIN.more}</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[34rem] border-collapse">
                  <thead>
                    <tr>
                      <Th align="left">Player</Th>
                      <Th align="left">Fixture</Th>
                      <Th>xP</Th>
                      <Th>As captain</Th>
                      <Th>Haul</Th>
                      <Th>Blank</Th>
                      <Th>Owned</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {more.map((option) => (
                      <tr key={option.id} className="hover:bg-ink-raised transition-colors">
                        <th scope="row" className="text-left py-2 pr-4 border-b border-line">
                          <PlayerLink id={option.id} className="font-display font-semibold text-sm tracking-tight">
                            {option.name}
                          </PlayerLink>
                          <span className="ml-2 font-mono text-[0.625rem] text-faint">
                            {option.team} · {option.position}
                          </span>
                        </th>
                        <td className="py-2 pr-4 border-b border-line">
                          <Fixtures option={option} />
                        </td>
                        <Td strong>{option.xp.toFixed(1)}</Td>
                        <Td>{(option.xp * 2).toFixed(1)}</Td>
                        <Td>{pct(option.pHaul)}</Td>
                        <Td>{pct(option.pBlank)}</Td>
                        <Td>{option.ownership.toFixed(1)}%</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {captain.record.length > 0 && <Record record={captain.record} />}

      <details className="mt-16 border-t border-line-bright pt-6 group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
          <span className="font-display text-2xl font-black tracking-[-0.03em]">
            {CAPTAIN.methodTitle}
          </span>
          <span aria-hidden className="font-mono text-lime transition-transform group-open:rotate-45">
            +
          </span>
        </summary>
        <div className="mt-6 space-y-4 max-w-prose text-sm text-dim leading-relaxed">
          {CAPTAIN.method.map((paragraph) => (
            <p key={paragraph.slice(0, 24)}>{fill(paragraph, values)}</p>
          ))}
        </div>
        <div className="mt-6 overflow-x-auto max-w-md">
          <table className="w-full border-collapse font-mono text-xs tabular-nums">
            <thead>
              <tr>
                <Th align="left">It said</Th>
                <Th>It happened</Th>
                <Th>Players</Th>
              </tr>
            </thead>
            <tbody>
              {captain.evidence.calibration.map((bin) => (
                <tr key={bin.predicted}>
                  <td className="py-1.5 border-b border-line text-dim">{pct(bin.predicted)}</td>
                  <td className="py-1.5 border-b border-line text-right">{pct(bin.observed)}</td>
                  <td className="py-1.5 border-b border-line text-right text-faint">{bin.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <PageFootnote className="mt-12">{fill(PAGES.captain.footnote, values)}</PageFootnote>
    </div>
  );
}

function OptionCard({ option, rank, haul }: { option: CaptainOption; rank: number; haul: number }) {
  const colour = clubColours(option.team).primary;
  const split = outcomes(option);
  const fixture = option.fixtures[0];

  return (
    <li className="relative flex flex-col bg-ink-raised border border-line">
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: colour }} />

      <div className="flex items-start gap-3 p-4 pl-5">
        <span className={`font-mono text-xs tabular-nums pt-1 w-4 ${rank === 1 ? "text-lime" : "text-faint"}`}>
          {rank}
        </span>
        <PlayerPhoto playerCode={option.code} name={option.name} size={44} />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-semibold tracking-tight truncate">
            <PlayerLink id={option.id}>{option.name}</PlayerLink>
          </h3>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
            <Badge teamCode={option.teamCode} team={option.team} size={12} />
            {option.team} · {option.position} · £{option.price.toFixed(1)}m · {option.ownership.toFixed(1)}%
          </div>
          <div className="mt-2">
            <Fixtures option={option} />
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-mono text-2xl font-bold tabular-nums text-lime leading-none">
            {option.xp.toFixed(1)}
          </div>
          <div className="kicker mt-1 !text-[0.5625rem]">xPts</div>
          <div className="mt-1 font-mono text-[0.625rem] text-faint tabular-nums">
            {(option.xp * 2).toFixed(1)} as captain
          </div>
        </div>
      </div>

      <div className="px-5 pb-4">
        <OutcomeBar split={split} haul={haul} />
        <div className="mt-1.5 flex justify-between font-mono text-[0.625rem] tabular-nums">
          <span className="text-dim">Blank {pct(split.blank)}</span>
          <span className="text-dim">Haul {pct(split.haul)}</span>
        </div>
      </div>

      <dl className="mt-auto grid grid-cols-4 border-t border-line font-mono text-[0.625rem] tabular-nums">
        <Stat label="Starts" value={pct(option.p60)} hint="Chance of playing 60 minutes or more" />
        <Stat label="xG/90" value={option.xg90.toFixed(2)} hint="Expected goals per 90, this season blended with last" />
        <Stat label="xA/90" value={option.xa90.toFixed(2)} hint="Expected assists per 90" />
        <Stat
          label="Team xG"
          value={fixture ? fixture.teamGoals.toFixed(2) : "—"}
          hint="Goals his team is expected to score in this match"
        />
      </dl>
    </li>
  );
}

/**
 * A week in three parts: blank, some returns, a haul.
 *
 * Ordered left to right from worst to best so the bars compare down the list.
 * Values are printed beneath, so the colours never have to be decoded alone.
 */
function OutcomeBar({ split, haul }: { split: ReturnType<typeof outcomes>; haul: number }) {
  const parts = [
    { key: "blank", share: split.blank, colour: "var(--color-fdr-3)", label: "Blank (2 or fewer)" },
    { key: "returns", share: split.returns, colour: "var(--color-luck-expected)", label: `Returns (3 to ${haul - 1})` },
    { key: "haul", share: split.haul, colour: "var(--color-luck-next)", label: `Haul (${haul}+)` },
  ];
  return (
    <div className="flex h-2 gap-[2px]" role="img" aria-label={parts.map((p) => `${p.label} ${pct(p.share)}`).join(", ")}>
      {parts.map((part) =>
        part.share > 0 ? (
          <span
            key={part.key}
            className="h-full first:rounded-l-sm last:rounded-r-sm"
            style={{ width: `${part.share * 100}%`, background: part.colour }}
            title={`${part.label}: ${pct(part.share)}`}
          />
        ) : null,
      )}
    </div>
  );
}

function Legend({ className, haul }: { className?: string; haul: number }) {
  const items = [
    { colour: "var(--color-fdr-3)", label: "Blank, 2 or fewer" },
    { colour: "var(--color-luck-expected)", label: `Returns, 3 to ${haul - 1}` },
    { colour: "var(--color-luck-next)", label: `Haul, ${haul}+` },
  ];
  return (
    <ul className={`${className} flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-dim`} aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-2 w-3 rounded-sm" style={{ background: item.colour }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function Fixtures({ option }: { option: CaptainOption }) {
  return (
    <span className="inline-flex gap-1">
      {option.fixtures.map((f) => (
        <span
          key={`${f.opponent}-${f.isHome}`}
          className={`font-mono text-[0.625rem] px-1.5 py-0.5 ${fdrStyle(f.difficulty)}`}
          title={`${f.isHome ? "Home" : "Away"} to ${f.opponent} · clean-sheet chance ${pct(f.cleanSheet)}`}
        >
          {f.isHome ? f.opponent.toUpperCase() : f.opponent.toLowerCase()} ({f.isHome ? "H" : "A"})
        </span>
      ))}
    </span>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="px-3 py-2 border-r border-line last:border-r-0" title={hint}>
      <dt className="text-faint">{label}</dt>
      <dd className="mt-0.5 text-sm text-chalk">{value}</dd>
    </div>
  );
}

function Record({ record }: { record: CaptainWeek[] }) {
  const totals = recordTotals(record);
  return (
    <section className="mt-14">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{CAPTAIN.record}</h2>
        <p className="text-sm text-dim max-w-2xl">{CAPTAIN.recordBlurb}</p>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[34rem] border-collapse">
          <thead>
            <tr>
              <Th align="left">GW</Th>
              <Th align="left">Top pick here</Th>
              <Th>Pts</Th>
              <Th align="left">Most captained</Th>
              <Th>Pts</Th>
              <Th align="left">Best on the night</Th>
              <Th>Pts</Th>
            </tr>
          </thead>
          <tbody>
            {record.map((week) => (
              <tr key={week.round}>
                <td className="py-2 pr-4 border-b border-line font-mono text-xs text-faint">{week.round}</td>
                <td className="py-2 pr-4 border-b border-line text-sm">{week.pick}</td>
                <Td strong>{week.pickPoints}</Td>
                <td className="py-2 px-2 border-b border-line text-sm text-dim">{week.crowd ?? "—"}</td>
                <Td>{week.crowdPoints ?? "—"}</Td>
                <td className="py-2 px-2 border-b border-line text-sm text-dim">{week.best ?? "—"}</td>
                <Td>{week.bestPoints ?? "—"}</Td>
              </tr>
            ))}
            <tr>
              <td className="py-2 pr-4 font-mono text-xs text-faint">Total</td>
              <td />
              <Td strong>{totals.pick}</Td>
              <td />
              <Td strong>{totals.crowd}</Td>
              <td />
              <Td>{totals.best}</Td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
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

function Td({ children, strong = false }: { children: React.ReactNode; strong?: boolean }) {
  return (
    <td
      className={`text-right py-2 px-2 border-b border-line font-mono text-sm tabular-nums whitespace-nowrap ${
        strong ? "text-chalk font-bold" : "text-dim"
      }`}
    >
      {children}
    </td>
  );
}
