import type { CSSProperties } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { LINEUPS } from "@/content/copy";
import { lineName, placeSide } from "@/lib/formation";
import type { LineupPlayer, LineupSide } from "@/lib/types";

/**
 * Both predicted elevens on one pitch, in the formation each club plays.
 *
 * One set of markup, two orientations: on a phone the pitch runs top to
 * bottom with the home side at the top; given the width, it turns on its side
 * with the home side on the left. lib/formation.ts works out both positions
 * for every player here on the server, and CSS picks one (`.match-pitch` in
 * globals.css), so nothing moves once the page has loaded.
 */
export function MatchPitch({ home, away }: { home: LineupSide; away: LineupSide }) {
  return (
    <div>
      <div className="flex items-end justify-between gap-3 pb-3">
        <SideLabel side={home} />
        <SideLabel side={away} alignRight />
      </div>
      {/* To the screen's edges on a phone, undoing the page's px-4: a line of
          five needs every pixel. */}
      <div className="@container -mx-4 sm:mx-0">
        <div className="match-pitch sm:rounded-lg" data-testid="match-pitch">
          <Markings />
          <Eleven side={home} end="home" />
          <Eleven side={away} end="away" />
        </div>
      </div>
    </div>
  );
}

function SideLabel({ side, alignRight = false }: { side: LineupSide; alignRight?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${alignRight ? "flex-row-reverse text-right" : ""}`}>
      <Badge teamCode={side.code} team={side.team} size={34} />
      <div>
        <div className="text-sm font-semibold leading-tight">{side.name}</div>
        <div className={`mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 ${alignRight ? "flex-row-reverse" : ""}`}>
          <span className="figure text-xl sm:text-2xl">{side.formation}</span>
          {!side.formationKnown && <span className="font-mono text-2xs text-dim">{LINEUPS.formationGuess}</span>}
        </div>
      </div>
    </div>
  );
}

/** Halfway line, centre circle, and at each end the two boxes, the spot and the arc. */
function Markings() {
  return (
    <div aria-hidden>
      <span className="mp-halfway" />
      <span className="mp-circle" />
      <End />
      <End far />
    </div>
  );
}

function End({ far = false }: { far?: boolean }) {
  return (
    <span className={`mp-end ${far ? "mp-far" : ""}`}>
      <span className="mp-area" />
      <span className="mp-six" />
      <span className="mp-spot" />
      <span className="mp-arc" />
    </span>
  );
}

/** One side, read line by line from its keeper, each line from its right. */
function Eleven({ side, end }: { side: LineupSide; end: "home" | "away" }) {
  const byId = new Map(side.xi.map((player) => [player.id, player]));
  const roles = new Map(side.xi.map((player) => [player.id, player.role]));
  const tall = new Map(placeSide(side.lines, end, "tall", roles).map((spot) => [spot.id, spot]));
  const wide = new Map(placeSide(side.lines, end, "wide", roles).map((spot) => [spot.id, spot]));

  return (
    // role="list": Safari drops list semantics from an unstyled list.
    <ol role="list" aria-label={`${side.name}, ${side.formation}`} data-side={end}>
      {side.lines.map((line, index) => (
        <li key={index}>
          <ul role="list" aria-label={lineName(index, side.lines.length)}>
            {line.map((id) => {
              const player = byId.get(id);
              const t = tall.get(id);
              const w = wide.get(id);
              if (!player || !t || !w) return null;
              const spots = {
                "--tall-x": `${t.x.toFixed(2)}%`,
                "--tall-y": `${t.y.toFixed(2)}%`,
                "--wide-x": `${w.x.toFixed(2)}%`,
                "--wide-y": `${w.y.toFixed(2)}%`,
              } as CSSProperties;
              return (
                <li key={id} className="mp-marker" style={spots}>
                  <Marker player={player} />
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/** Nailed, likely, or in doubt: the ring colour, matching the legend. */
function ring(p: number): string {
  if (p >= 0.8) return "ring-white/60";
  if (p >= 0.5) return "ring-caution";
  return "ring-flare";
}

/**
 * The planner's pitch card at marker size: the photo is the card, with his
 * chance of starting on its lower edge and his name beneath.
 */
function Marker({ player }: { player: LineupPlayer }) {
  const chance = `${Math.round(player.p * 100)}%`;
  return (
    <PlayerLink
      id={player.id}
      plain
      title={player.news || undefined}
      className="group flex min-h-11 flex-col items-center rounded-md focus-visible:-outline-offset-2"
    >
      <span className="sr-only">
        {player.name}, {chance} likely to start{player.flag ? ", flagged" : ""}
      </span>
      <span
        aria-hidden
        className={`relative block h-[2.625rem] w-10 overflow-hidden rounded-md bg-ink-raised ring-2 @3xl:h-[3.25rem] @3xl:w-[3.125rem] ${ring(player.p)}`}
      >
        {/* His initials, for a missing photo, sit where the face goes: clear of
            the figure below, and hidden when there is a face. */}
        <PlayerPhoto
          playerCode={player.code}
          name={player.name}
          fill
          className="!bg-transparent [&>span]:-translate-y-2.5 [&>span]:text-2xs [&>span]:text-dim"
        />
        {player.flag && <span className="absolute right-1 top-1 size-2 rounded-full bg-flare ring-2 ring-ink" />}
        <span className="absolute inset-x-0 bottom-0 bg-ink/85 text-center font-mono text-2xs font-bold leading-[0.875rem] tabular-nums">
          {chance}
        </span>
      </span>
      {/* Inline, so a name on two lines gets a plate the shape of its words. */}
      <span
        aria-hidden
        className="mt-[3px] max-w-full text-center text-2xs font-semibold leading-[0.8125rem] tracking-[-0.03em] @3xl:tracking-[-0.02em] text-balance wrap-anywhere @3xl:text-xs @3xl:leading-[0.875rem]"
      >
        <span className="rounded-sm bg-ink/80 box-decoration-clone px-px decoration-lime/70 underline-offset-2 group-hover:underline @3xl:px-1">
          {player.name}
        </span>
      </span>
    </PlayerLink>
  );
}
