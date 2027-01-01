import type { ReactNode } from "react";

import { PlayerLink } from "@/components/player-link";
import { BookingNote } from "@/components/transfer-notes";
import { type MoveSet, type Paid, sellPrice } from "@/lib/plan";
import type { Outlook } from "@/lib/transfer-outlook";
import type { Player } from "@/lib/types";

/** Two or three transfers made together, with what they add up to. */
export function MoveSetCard({
  set,
  byId,
  outlook,
  paid,
  span,
  gainOn,
  narrow = false,
  children,
}: {
  set: MoveSet;
  byId: Map<number, Player>;
  outlook: Outlook;
  /** Purchase prices, for what each sale raises. */
  paid: Paid;
  /** What the gain is measured over, e.g. "5 GWs". */
  span: string;
  /** Who a differential gain is on, e.g. "on the 10k to 100k band". */
  gainOn: string;
  /** In a side panel: wrap a pair's club and prices as one, never mid-price. */
  narrow?: boolean;
  /** What the reader can do with the set. */
  children: ReactNode;
}) {
  return (
    <li className="bg-ink px-4 py-3">
      <ul className="space-y-1.5">
        {set.moves.map((move) => {
          const out = byId.get(move.out);
          const incoming = byId.get(move.in);
          if (!out || !incoming) return null;
          return (
            <li key={`${move.out}-${move.in}`} className="text-sm">
              <span className="text-dim line-through decoration-flare/70">
                {out.web_name}
              </span>
              <span className="mx-1.5 text-faint" aria-hidden>
                →
              </span>
              <span className="sr-only">for</span>
              <PlayerLink id={incoming.id} className="font-semibold">
                {incoming.web_name}
              </PlayerLink>
              {narrow && "\u2002"}
              <span className={`font-mono text-2xs text-faint ${narrow ? "inline-block" : "ml-2"}`}>
                {incoming.team} · £{sellPrice(paid, out).toFixed(1)}m → £
                {incoming.price.toFixed(1)}m
              </span>
              <BookingNote player={incoming} outlook={outlook} />
              <BookingNote player={out} outlook={outlook} />
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <div>
          {set.rankGain !== undefined ? (
            <>
              <span className="font-mono text-lg font-bold tabular-nums text-chalk">
                {set.rankGain > 0 ? "+" : ""}
                {set.rankGain.toFixed(1)}
              </span>{" "}
              <span className="text-xs text-faint">{gainOn}</span>
              <div className="text-xs text-faint">
                {set.gain >= 0 ? "+" : ""}
                {set.gain.toFixed(1)} xP over {span}
              </div>
            </>
          ) : (
            <>
              <span className="font-mono text-lg font-bold tabular-nums text-rise">
                +{set.gain.toFixed(1)}
              </span>{" "}
              <span className="text-xs text-faint">xP over {span}</span>
            </>
          )}
          {set.hits > 0 && (
            <div className="text-xs text-flare">
              −{set.hits} in hits: {set.net > 0 ? "+" : ""}
              {set.net.toFixed(1)} after them
            </div>
          )}
          <div className="font-mono text-2xs text-faint">
            £{set.bank.toFixed(1)}m left in the bank
          </div>
        </div>
        {children}
      </div>
    </li>
  );
}
