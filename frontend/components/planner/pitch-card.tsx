import type { ReactNode } from "react";

import { PlayerPhoto } from "@/components/crest";
import { SetPieceTags } from "@/components/set-piece-tags";
import { FixtureChips } from "@/components/squad-card";
import { clubColours } from "@/lib/club-colours";
import type { SetPiece } from "@/lib/set-pieces";
import type { TickerCell } from "@/lib/types";

/**
 * Card width on the planner's pitch, the smaller of two limits:
 *
 * - A fifth of the pitch less its padding and gaps, so five always fit a row.
 *   Measured from the @container, because the side panel makes the viewport a
 *   poor guide to the pitch's width.
 * - What lets all five rows, bench included, fit the window's height. Each row
 *   is a square photo (the width) plus two strips; 22rem covers the strips,
 *   gaps and headings. The floor stops a short window making cards unreadable.
 */
export const PITCH_CARD_SIZE =
  "min-w-0 w-[min(calc((100cqw-1.75rem)/5),clamp(5rem,calc((100svh-22rem)/5),8.5rem))]";

/**
 * Shows something only where cards are at least 5.5rem wide, enough for three
 * figures: PITCH_CARD_SIZE reaches that in a window 49.5rem tall, on a pitch
 * past the @lg width.
 */
export const WIDE_CARDS_ONLY = "hidden @lg:[@media(min-height:49.5rem)]:inline";

/**
 * One player on the planner's pitch. The photo is the card: figures sit on its
 * lower edge, and only the name and next fixtures take room beneath it.
 *
 * Inputs: the player's details, markers and figures. Presentational
 * only; the caller wraps it in a button.
 */
export function PitchCard({
  name,
  photoCode,
  team,
  marker,
  incoming = false,
  flag,
  fixtures,
  setPieces = [],
  left,
  price,
  right,
}: {
  name: string;
  photoCode: number;
  team: string;
  /** Captain, vice or triple captain. */
  marker?: "C" | "V" | "3";
  /** Bought this gameweek. */
  incoming?: boolean;
  flag?: "doubt" | "out";
  /** The next gameweeks' fixtures, one list per gameweek. */
  fixtures: TickerCell[][];
  setPieces?: readonly SetPiece[];
  /** Figures on the photo's lower edge. */
  left: ReactNode;
  /** Between the other two, where there is room. */
  price: ReactNode;
  right: ReactNode;
}) {
  const { primary } = clubColours(team);

  return (
    <div className="overflow-hidden rounded-md bg-ink text-chalk shadow-[0_2px_6px_rgb(0_0_0/0.35)]">
      <div
        className="relative aspect-[8/9] overflow-hidden text-left @lg:aspect-square"
        style={{
          background: `linear-gradient(170deg, color-mix(in srgb, ${primary} 88%, white), color-mix(in srgb, ${primary} 72%, black))`,
        }}
      >
        {/* Taller than its box, so the crop falls below the chest. Small cards
            keep a little more height, or the tags would reach the chin. */}
        <PlayerPhoto playerCode={photoCode} name={name} fill className="!bg-transparent" />
        {marker && (
          <span
            role="img"
            aria-label={marker === "C" ? "Captain" : marker === "V" ? "Vice captain" : "Triple captain"}
            className="absolute left-0.5 top-0.5 flex size-5 items-center justify-center rounded-full bg-ink font-mono text-2xs font-bold text-lime @lg:left-1 @lg:top-1"
          >
            {marker}
          </span>
        )}
        <span className="absolute right-0.5 top-0.5 flex flex-col items-end gap-1 @lg:right-1 @lg:top-1">
          {incoming && <span className="rounded-sm bg-ink px-1 font-mono text-2xs font-bold text-lime">IN</span>}
          {flag && (
            <span
              role="img"
              aria-label={flag === "doubt" ? "Doubtful" : "Unlikely to play"}
              className={`m-0.5 size-2.5 rounded-full ring-2 ring-white ${flag === "doubt" ? "bg-caution" : "bg-flare"}`}
            />
          )}
        </span>
        <div className="absolute inset-x-0 bottom-0">
          <SetPieceTags roles={setPieces} className="flex-wrap px-0.5 pb-0.5 @lg:px-1" />
          <div className="flex items-baseline justify-between bg-ink/75 px-1 font-mono text-2xs leading-[1.6] tabular-nums">
            <span>{left}</span>
            <span className={WIDE_CARDS_ONLY}>{price}</span>
            <span className="font-bold @lg:text-xs">{right}</span>
          </div>
        </div>
      </div>
      <div className="truncate px-px py-0.5 text-center @lg:px-1 text-2xs font-semibold @lg:text-xs">{name}</div>
      <FixtureChips fixtures={fixtures} />
    </div>
  );
}
