"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import type { LivePlayer } from "@/components/live-pitch";
import { PlayerLink } from "@/components/player-link";
import { PointsBreakdown } from "@/components/points-breakdown";
import type { LivePickRow } from "@/lib/live-pitch";

/**
 * One player's gameweek, opened by tapping his card on the live pitch. A sheet
 * from the bottom on a phone, a panel in the middle on anything wider.
 *
 * A native modal <dialog>, like the planner's sheet, so the browser keeps
 * focus inside, closes it on Escape and returns focus to the card.
 */
export function LiveSheet({
  row,
  player,
  onDismiss,
}: {
  row: LivePickRow;
  player: LivePlayer | undefined;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const name = player?.web_name ?? `Player ${row.element}`;

  useEffect(() => {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    // The name first, so a screen reader starts with whose sheet this is.
    heading.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onClose={onDismiss}
      // The dialog's own box is fully covered by its content, so a click that
      // lands on the dialog itself is on the backdrop.
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="hz-sheet m-0 mx-auto mt-auto max-h-[94dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-lg border border-line-bright bg-ink-raised p-0 text-chalk backdrop:bg-ink/75 max-sm:border-x-0 max-sm:border-b-0 sm:m-auto sm:w-[min(92vw,26rem)] sm:rounded-lg"
    >
      <div className="pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center gap-4 border-b border-line py-4 pl-4 pr-2">
          <span className="size-16 shrink-0 overflow-hidden rounded-md bg-ink">
            <PlayerPhoto playerCode={player?.code ?? null} name={name} fill className="!bg-transparent" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id={headingId}
              ref={heading}
              tabIndex={-1}
              className="truncate text-2xl font-bold leading-tight tracking-tight focus:outline-none"
            >
              {name}
            </h2>
            {player && (
              <p className="mt-0.5 flex items-center gap-2 text-sm text-dim">
                <Badge teamCode={player.team_code} team={player.team} size={18} />
                {player.team} {player.position} · {row.minutes}&apos;
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close"
            className="grid size-11 shrink-0 place-items-center text-dim transition-colors hover:text-chalk"
          >
            <X size={24} strokeWidth={1.75} aria-hidden />
          </button>
        </div>

        <div className="px-4 pb-5">
          <PointsBreakdown
            lines={row.breakdown}
            bps={row.bps}
            provisionalBonus={row.provisionalBonus}
            points={row.points}
            multiplier={row.multiplier}
          />
          <p className="mt-4 text-sm">
            <PlayerLink id={row.element} plain className="link-rule text-dim hover:text-chalk">
              Full player page
            </PlayerLink>
          </p>
        </div>
      </div>
    </dialog>
  );
}
