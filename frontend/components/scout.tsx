"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { SetPieceTags } from "@/components/set-piece-tags";
import { SCOUT_BANDS } from "@/content/copy";
import { clubColours } from "@/lib/club-colours";
import { fdrStyle } from "@/lib/fdr";
import { type Reason, reasons } from "@/lib/scout-reasons";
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
  attack: "text-lime",
  defence: "text-rise",
  minutes: "text-dim",
  fixtures: "text-fdr-2",
  form: "text-dim",
  warning: "text-flare",
};

export function ScoutBoard({ scout }: { scout: Scout }) {
  const [position, setPosition] = useState<Position | "ALL">("ALL");
  const [maxPrice, setMaxPrice] = useState(15.5);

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
          <div className="flex" data-glide>
            {POSITIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setPosition(option)}
                aria-pressed={position === option}
                className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 transition-colors ${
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
            max={15.5}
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
          <div key={band.key} className="mt-12">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{band.title}</h2>
              <p className="text-sm text-dim">{band.blurb}</p>
            </div>

            {picks.length === 0 ? (
              <p className="mt-4 text-sm text-faint">
                Nothing in this band matches those filters.
              </p>
            ) : (
              <div className="mt-5 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
                {picks.map((pick, index) => (
                  <PickCard key={pick.id} pick={pick} rank={index + 1} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

function PickCard({ pick, rank }: { pick: ScoutPick; rank: number }) {
  const colour = clubColours(pick.team).primary;
  const why = reasons(pick);

  return (
    <article className="relative flex flex-col bg-ink-raised border border-line hover:border-line-bright transition-colors">
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ background: colour }}
      />

      <div className="flex items-start gap-3 p-4 pl-5">
        <span className="font-mono text-xs text-faint tabular-nums pt-1 w-4">{rank}</span>
        <PlayerPhoto playerCode={pick.code} name={pick.name} size={40} />

        <div className="min-w-0 flex-1">
          <h3 className="font-display font-semibold tracking-tight truncate">
            <PlayerLink id={pick.id}>{pick.name}</PlayerLink>
            <SetPieceTags roles={pick.evidence.setPieces ?? []} className="ml-1.5 align-middle" />
          </h3>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
            <Badge teamCode={pick.teamCode} team={pick.team} size={12} />
            {pick.team} · {pick.position} · £{pick.price.toFixed(1)}m · {pick.ownership.toFixed(1)}%
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="font-mono text-2xl font-bold tabular-nums text-lime leading-none">
            {pick.xp.toFixed(1)}
          </div>
          <div className="kicker mt-1 !text-[0.5625rem]">xPts</div>
        </div>
      </div>

      <ul className="px-5 pb-3 space-y-1">
        {why.map((reason) => (
          <li key={reason.text} className="flex gap-2 text-xs leading-snug">
            <span className={`${REASON_TONE[reason.kind]} shrink-0`} aria-hidden>
              —
            </span>
            <span className="text-dim">{reason.text}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto flex items-center gap-1 border-t border-line px-5 py-2.5">
        {pick.fixtures.map((fixture) => (
          <span
            key={`${fixture.round}-${fixture.opponent}`}
            className={`flex-1 text-center font-mono text-[0.625rem] py-1 ${fdrStyle(fixture.difficulty)}`}
            title={`GW${fixture.round}: ${fixture.opponent} ${fixture.isHome ? "(H)" : "(A)"} — ${fixture.xp.toFixed(1)} xPts`}
          >
            {fixture.isHome ? fixture.opponent.toUpperCase() : fixture.opponent.toLowerCase()}
          </span>
        ))}
      </div>
    </article>
  );
}
