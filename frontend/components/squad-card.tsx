import type { ReactNode } from "react";

import { PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { SetPieceTags } from "@/components/set-piece-tags";
import { clubColours } from "@/lib/club-colours";
import { fdrStyle } from "@/lib/fdr";
import type { SetPiece } from "@/lib/set-pieces";
import type { TickerCell } from "@/lib/types";

/** Card widths, shrinking when five share a phone's row; shared with the empty slots that sit in the same rows. */
export const CARD_SIZE = "w-[4.5rem] min-w-0 sm:w-[6.5rem]";

/**
 * Card width on the planner's pitch: a fifth of the pitch, less its padding
 * and gaps (the two constants below), so a row of five always fits. Measured
 * from the nearest @container, because the planner's side panel makes the
 * viewport a poor guide to how wide the pitch is.
 */
export const LARGE_CARD_SIZE =
  "w-[min(8.5rem,calc((100cqw-1.5rem)/5))] min-w-0 @lg:w-[min(8.5rem,calc((100cqw-3rem)/5))]";
export const LARGE_CARD_ROW = "flex justify-center gap-1 @lg:gap-2 @3xl:gap-3";
export const LARGE_CARD_INSET = "px-1 @lg:px-2";

/**
 * One player on a pitch: the planner's cards and a manager's points breakdown.
 *
 * Presentational only — the caller decides what the card does (a button in
 * the planner, a static tile in a league) and what goes in the footer (the
 * projection, or the points scored). The photo sits on the club's colour,
 * shaded from a touch lighter at the top to a touch darker at the foot, so
 * it sits in a dark theme without dark kits disappearing on the pitch.
 */
export function SquadCard({
  name,
  playerId,
  photoCode,
  team,
  marker,
  corner,
  flag,
  fixtures,
  footer,
  setPieces = [],
  large = false,
}: {
  name: string;
  /** Link the name to the player's page. Leave out when the card is itself a button. */
  playerId?: number;
  photoCode: number;
  team: string;
  /** Top-left disc: "C", "V", "3" for a triple captain. */
  marker?: string;
  /** Top-right tag, such as "IN" for a player bought this week. */
  corner?: string;
  /** Injury or doubt dot; true for serious, "doubt" for 50% or better. */
  flag?: "doubt" | "out";
  /** Fixture chips, one slot per gameweek. */
  fixtures?: TickerCell[][];
  footer: ReactNode;
  /** First-choice set-piece duties, shown as P / FK / C tags on the photo. */
  setPieces?: readonly SetPiece[];
  /** Photo across the whole card, type stepping up with the @container. Pair with LARGE_CARD_SIZE. */
  large?: boolean;
}) {
  const { primary } = clubColours(team);

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-md text-left shadow-[0_1px_0_rgb(0_0_0/0.25)]">
      {marker && (
        <span role="img"
          className={`absolute z-10 flex size-5 items-center justify-center rounded-full bg-ink font-mono text-2xs font-bold text-lime ${
            large ? "left-0.5 top-0.5 @lg:left-1 @lg:top-1 @2xl:size-6 @2xl:text-xs" : "left-1 top-1"
          }`}
          aria-label={marker === "C" ? "Captain" : marker === "V" ? "Vice captain" : "Triple captain"}
        >
          {marker}
        </span>
      )}
      {corner && (
        <span className={`absolute z-10 rounded-sm bg-ink px-1 font-mono text-2xs font-bold text-lime ${
            large ? "right-0.5 top-0.5 @lg:right-1 @lg:top-1 @2xl:text-xs" : "right-1 top-1"
          }`}
        >
          {corner}
        </span>
      )}
      {flag && (
        <span role="img"
          aria-label={flag === "doubt" ? "Doubtful" : "Unlikely to play"}
          className={`absolute right-1 top-7 z-10 size-2.5 rounded-full ring-2 ring-white ${
            flag === "doubt" ? "bg-caution" : "bg-flare"
          }`}
        />
      )}

      <div
        className={`relative flex justify-center ${large ? "" : "pt-2"}`}
        style={{
          background: `linear-gradient(170deg, color-mix(in srgb, ${primary} 88%, white), color-mix(in srgb, ${primary} 72%, black))`,
        }}
      >
        <PlayerPhoto playerCode={photoCode} name={name} size={52} fill={large} className="!bg-transparent" />
        <SetPieceTags
          roles={setPieces}
          // Three tags are wider than a narrow phone's card: wrap, don't clip.
          className={large ? "absolute inset-x-0.5 bottom-0.5 flex-wrap @lg:inset-x-1 @lg:bottom-1" : "absolute bottom-0.5 left-1"}
        />
      </div>
      <div
        className={`truncate bg-[#dfe3e7] px-1 py-1 text-center text-2xs font-semibold text-ink ${
          large ? "@lg:text-xs @2xl:text-sm" : ""
        }`}
      >
        {playerId === undefined ? name : <PlayerLink id={playerId}>{name}</PlayerLink>}
      </div>
      {fixtures && <FixtureChips fixtures={fixtures} />}
      <div className="flex-1 bg-[#c4cbd1] px-1.5 py-1 font-mono text-2xs tabular-nums text-ink">{footer}</div>
    </div>
  );
}

/**
 * The next few gameweeks as coloured chips: upper case at home, lower case
 * away, a grey dash for a blank. A double gameweek splits its slot in two.
 */
function FixtureChips({ fixtures }: { fixtures: TickerCell[][] }) {
  return (
    <div className="flex gap-px bg-[#dfe3e7]">
      {fixtures.map((gameweek, i) => (
        <div key={i} className="flex min-w-0 flex-1 gap-px">
          {gameweek.length === 0 ? (
            <span className="flex-1 bg-fdr-3 py-0.5 text-center font-mono text-2xs leading-tight text-chalk/60">—</span>
          ) : (
            gameweek.map((f, j) => (
              <span
                key={j}
                title={`${f.opponent} (${f.isHome ? "home" : "away"}), difficulty ${f.difficulty}`}
                className={`min-w-0 flex-1 overflow-hidden py-0.5 text-center font-mono text-2xs font-bold leading-tight ${fdrStyle(f.difficulty)}`}
              >
                {label(f, gameweek.length > 1)}
              </span>
            ))
          )}
        </div>
      ))}
    </div>
  );
}

function label(fixture: TickerCell, short: boolean): string {
  const name = short ? fixture.opponent.slice(0, 2) : fixture.opponent;
  return fixture.isHome ? name.toUpperCase() : name.toLowerCase();
}
