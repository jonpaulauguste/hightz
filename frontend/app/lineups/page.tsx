import type { Metadata } from "next";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PageFootnote, PageHeader } from "@/components/page-header";
import { fill, PAGES } from "@/content/copy";
import { getLineups } from "@/lib/data";
import { longDate, time } from "@/lib/format";
import type { LineupPlayer, LineupSide, Position } from "@/lib/types";

export const metadata: Metadata = {
  title: PAGES.lineups.title,
  description: PAGES.lineups.description,
};

const ROWS: Position[] = ["GKP", "DEF", "MID", "FWD"];

const pct = (share: number | undefined) => (share === undefined ? "—" : `${Math.round(share * 100)}%`);

/**
 * Predicted lineups. Static: nothing here changes between builds, so the page
 * is plain HTML with no client-side JavaScript of its own.
 */
export default function LineupsPage() {
  const lineups = getLineups();
  const evidence = lineups.evidence;
  const seasons = evidence.seasons ?? [];

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.lineups} values={{ gameweek: lineups.gameweek ?? "—" }} />

      <Legend />

      <div className="mt-8 space-y-6">
        {lineups.fixtures.map((fixture) => (
          <article key={fixture.id} className="border border-line bg-ink-raised">
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="font-display text-lg font-bold tracking-tight">
                {fixture.home.name} <span className="text-faint font-normal">v</span> {fixture.away.name}
              </h2>
              {fixture.kickoff && (
                <span className="font-mono text-xs text-faint">
                  {longDate(fixture.kickoff)} · {time(fixture.kickoff)}
                </span>
              )}
            </header>
            <div className="grid lg:grid-cols-2 lg:divide-x divide-line">
              <Side side={fixture.home} />
              <Side side={fixture.away} />
            </div>
          </article>
        ))}
      </div>

      <PageFootnote className="mt-12">
        {fill(PAGES.lineups.footnote, {
          seasons: seasons.length ? `${seasons[0]} to ${seasons[seasons.length - 1]}` : "three seasons",
          xi: pct(evidence.xi),
          deputy: pct(evidence.deputy),
          fallback: pct(evidence.fallback),
          cases: (evidence.cases ?? 0).toLocaleString("en-GB"),
        })}
      </PageFootnote>
    </div>
  );
}

function Side({ side }: { side: LineupSide }) {
  return (
    <section className="p-4">
      <div className="flex items-center gap-2">
        <Badge teamCode={side.code} team={side.team} size={18} />
        <span className="font-semibold">{side.team}</span>
        <span className="font-mono text-xs text-faint">{side.shape}</span>
      </div>

      <div className="mt-3 space-y-1.5">
        {ROWS.map((position) => (
          <div key={position} className="flex items-start gap-2">
            <span className="w-8 shrink-0 pt-1.5 font-mono text-[0.5625rem] text-faint">{position}</span>
            <div className="flex flex-wrap gap-1.5">
              {side.xi
                .filter((p) => p.position === position)
                .map((player) => (
                  <Chip key={player.id} player={player} />
                ))}
            </div>
          </div>
        ))}
      </div>

      {side.changes.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm">
          {side.changes.map((change) => (
            <li key={change.out.id} className="leading-snug">
              <span className="text-flare">Out:</span> <span className="font-semibold">{change.out.name}</span>
              <span className="text-faint"> — {change.reason}</span>
              {change.in && (
                <>
                  <span className="text-faint"> → </span>
                  <span className="text-lime">In:</span> <span className="font-semibold">{change.in.name}</span>
                  {change.why && <span className="text-faint"> ({change.why})</span>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {(side.risks.length > 0 || side.pushing.length > 0) && (
        <div className="mt-3 space-y-1 font-mono text-[0.6875rem] text-dim">
          {side.risks.length > 0 && (
            <p>
              <span className="text-fdr-4">Rotation risk:</span>{" "}
              {side.risks.map((p) => `${p.name} ${pct(p.p)}`).join(", ")}
            </p>
          )}
          {side.pushing.length > 0 && (
            <p>
              <span className="text-dim">Could start:</span>{" "}
              {side.pushing.map((p) => `${p.name} ${pct(p.p)}`).join(", ")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Solid when nailed, amber when unsure, red when more likely out than in. */
function tone(p: number): string {
  if (p >= 0.8) return "border-line-bright";
  if (p >= 0.5) return "border-fdr-4";
  return "border-flare";
}

function Chip({ player }: { player: LineupPlayer }) {
  return (
    <span
      className={`flex items-center gap-1.5 border bg-ink py-0.5 pl-0.5 pr-2 ${tone(player.p)}`}
      title={player.news || undefined}
    >
      <PlayerPhoto playerCode={player.code} name={player.name} size={22} />
      <span className="text-xs font-medium">{player.name}</span>
      <span className="font-mono text-[0.625rem] tabular-nums text-faint">{pct(player.p)}</span>
      {player.flag && <span aria-label="Flagged" className="size-1.5 rounded-full bg-flare" />}
    </span>
  );
}

function Legend() {
  const items = [
    ["border-line-bright", "Nailed, 80%+"],
    ["border-fdr-4", "Likely, 50–80%"],
    ["border-flare", "In doubt, under 50%"],
  ];
  return (
    <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-dim" aria-label="Legend">
      {items.map(([border, label]) => (
        <li key={label} className="flex items-center gap-2">
          <span aria-hidden className={`inline-block h-3 w-5 border ${border}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}
