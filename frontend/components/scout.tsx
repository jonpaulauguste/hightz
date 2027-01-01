"use client";

import { useMemo, useState } from "react";

import { ChevronDown } from "lucide-react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PickCard } from "@/components/pick-card";
import { PlayerLink } from "@/components/player-link";
import { SetPieceTags } from "@/components/set-piece-tags";
import { SCOUT_BANDS } from "@/content/copy";
import { fdrStyle } from "@/lib/fdr";
import { headlineReason, type Reason, reasons } from "@/lib/scout-reasons";
import type { Position, Scout, ScoutPick } from "@/lib/types";

const POSITIONS: Array<Position | "ALL"> = ["ALL", "GKP", "DEF", "MID", "FWD"];

/** How many picks each shelf shows. */
const PER_BAND = 6;

const BANDS = [
  { key: "popular" as const, ...SCOUT_BANDS.popular },
  { key: "spicy" as const, ...SCOUT_BANDS.spicy },
  { key: "differential" as const, ...SCOUT_BANDS.differential },
];

const REASON_TONE: Record<Reason["kind"], string> = {
  attack: "text-chalk",
  defence: "text-rise",
  minutes: "text-dim",
  fixtures: "text-fdr-2",
  form: "text-dim",
  warning: "text-flare",
};

export function ScoutBoard({ scout }: { scout: Scout }) {
  const [position, setPosition] = useState<Position | "ALL">("ALL");
  // The slider's top is the dearest player, rounded up to a step: a fixed top
  // silently drops anyone whose price rises past it.
  const topPrice = useMemo(
    () => Math.ceil(Math.max(4, ...scout.players.map((pick) => pick.price)) * 2) / 2,
    [scout.players],
  );
  const [maxPrice, setMaxPrice] = useState(topPrice);

  const pool = useMemo(
    () =>
      scout.players.filter(
        (pick) =>
          (position === "ALL" || pick.position === position) &&
          pick.price <= maxPrice &&
          // An injured or suspended player is not a recommendation, whatever
          // the projection says about the fixtures.
          pick.status === "a",
      ),
    [scout.players, position, maxPrice],
  );

  return (
    <section>
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
        <div className="flex items-center gap-3">
          <span className="kicker">Position</span>
          <div className="flex">
            {POSITIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setPosition(option)}
                aria-pressed={position === option}
                className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors ${
                  position === option
                    ? "bg-lime text-ink border-lime"
                    : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {option === "ALL" ? "All" : option}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-3">
          <span className="kicker">Up to</span>
          <input
            type="range"
            min={4}
            max={topPrice}
            step={0.5}
            value={maxPrice}
            onChange={(e) => setMaxPrice(Number(e.target.value))}
            className="w-32 accent-lime"
          />
          <span className="font-mono text-sm tabular-nums w-14">£{maxPrice.toFixed(1)}m</span>
        </label>

        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          next {scout.horizon} gameweeks
        </span>
      </div>

      {BANDS.map((band) => {
        const picks = pool.filter((pick) => pick.band === band.key).slice(0, PER_BAND);

        return (
          <div key={band.key} className="@container mt-12">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{band.title}</h2>
              <p className="text-sm text-dim">{band.blurb}</p>
            </div>

            {picks.length === 0 ? (
              <p className="mt-4 text-sm text-faint">
                Nothing in this band matches those filters.
              </p>
            ) : (
              <div className="mt-5 grid grid-cols-[minmax(0,1fr)] items-start gap-4 @5xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] @5xl:gap-8">
                <LeadPick pick={picks[0]} />
                {picks.length > 1 && (
                  <ol className="rule @container">
                    {picks.slice(1).map((pick, index) => (
                      <PickRow key={pick.id} pick={pick} rank={index + 2} />
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** Each shelf's best pick, with the whole case made in the open. */
function LeadPick({ pick }: { pick: ScoutPick }) {
  return (
    <PickCard
      hero
      rank={1}
      id={pick.id}
      name={pick.name}
      code={pick.code}
      team={pick.team}
      teamCode={pick.teamCode}
      position={pick.position}
      price={pick.price}
      ownership={pick.ownership}
      xp={pick.xp}
      belowMeta={<SetPieceTags roles={pick.evidence.setPieces ?? []} className="mt-2" />}
    >
      <Reasons pick={pick} className="px-5 pb-4 text-sm" />
      <Fixtures pick={pick} className="mt-auto border-t border-line px-5 py-3" />
    </PickCard>
  );
}

/**
 * The rest of the shelf: a line each, so six picks compare at a glance.
 *
 * Rows size themselves by the list's width, not the window's: the sidebar and
 * the lead card take their share first. 40rem is what a row needs to show its
 * fixtures, which is why the lead card only moves alongside at 64rem (22rem
 * card, 2rem gap, 40rem list).
 *
 * The line carries the one reason that says most; the button opens the rest.
 */
function PickRow({ pick, rank }: { pick: ScoutPick; rank: number }) {
  const [open, setOpen] = useState(false);
  const headline = headlineReason(reasons(pick));
  const detail = `scout-${pick.id}`;

  return (
    <li className="border-b border-line">
      <div className="flex items-center gap-3 py-2.5">
        <span className="w-4 shrink-0 font-mono text-xs tabular-nums text-faint">{rank}</span>
        <PlayerPhoto playerCode={pick.code} name={pick.name} size={36} />

        <div className="min-w-0 flex-1 @min-[49rem]:grid @min-[49rem]:grid-cols-[12.5rem_minmax(0,1fr)] @min-[49rem]:items-center @min-[49rem]:gap-4">
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-x-1.5 font-display font-semibold tracking-tight">
              <PlayerLink id={pick.id} className="truncate">
                {pick.name}
              </PlayerLink>
              <SetPieceTags roles={pick.evidence.setPieces ?? []} className="shrink-0" />
            </h3>
            <div className="mt-0.5 flex items-start gap-1.5 font-mono text-2xs text-dim">
              <Badge teamCode={pick.teamCode} team={pick.team} size={12} className="mt-0.5" />
              <span>
                {pick.team} · {pick.position} · £{pick.price.toFixed(1)}m · {pick.ownership.toFixed(1)}%
              </span>
            </div>
          </div>
          <p
            className={`mt-1 text-xs leading-snug @min-[49rem]:mt-0 ${
              headline.kind === "warning" ? "text-flare" : "text-dim"
            }`}
          >
            {headline.text}
          </p>
        </div>

        <Fixtures pick={pick} className="hidden w-56 shrink-0 @min-[40rem]:flex" />

        <span className="w-12 shrink-0 text-right font-mono text-lg font-bold tabular-nums leading-none">
          {pick.xp.toFixed(1)}
        </span>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={detail}
          aria-label={`Why ${pick.name}`}
          className="-my-1 -mr-2 grid size-11 shrink-0 place-items-center text-dim transition-colors hover:text-lime"
        >
          <ChevronDown size={18} aria-hidden className={open ? "rotate-180" : ""} />
        </button>
      </div>

      <div id={detail} hidden={!open} className="hz-unfold pb-4 pl-7 pr-2 md:pl-[4.75rem]">
        <Reasons pick={pick} className="text-sm" />
        <Fixtures pick={pick} className="mt-3 @min-[40rem]:hidden" />
      </div>
    </li>
  );
}

function Reasons({ pick, className = "" }: { pick: ScoutPick; className?: string }) {
  return (
    <ul className={`space-y-1.5 ${className}`}>
      {reasons(pick).map((reason) => (
        <li key={reason.text} className="flex gap-2 leading-snug">
          <span className={`${REASON_TONE[reason.kind]} shrink-0`} aria-hidden>
            —
          </span>
          <span className="text-dim">{reason.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Fixtures({ pick, className = "" }: { pick: ScoutPick; className?: string }) {
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      {pick.fixtures.map((fixture) => (
        <span
          key={`${fixture.round}-${fixture.opponent}`}
          className={`flex-1 py-1 text-center font-mono text-2xs ${fdrStyle(fixture.difficulty)}`}
          title={`GW${fixture.round}: ${fixture.opponent} ${fixture.isHome ? "(H)" : "(A)"} — ${fixture.xp.toFixed(1)} xPts`}
        >
          {fixture.isHome ? fixture.opponent.toUpperCase() : fixture.opponent.toLowerCase()}
        </span>
      ))}
    </div>
  );
}
