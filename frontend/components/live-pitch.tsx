"use client";

import { useState } from "react";

import { PlayerPhoto } from "@/components/crest";
import { LiveSheet } from "@/components/live-sheet";
import { clubBackdrop } from "@/lib/club-colours";
import type { FixtureState } from "@/lib/live";
import { armband, cardScore, type LivePickRow, pitchLines, splitSquad } from "@/lib/live-pitch";
import type { Player } from "@/lib/types";

/** All this view needs of a player: who, where he plays, and which photo. */
export type LivePlayer = Pick<Player, "id" | "code" | "web_name" | "team" | "team_code" | "position">;

/**
 * Card width, the smallest of: a fifth of the pitch, so five fit a row on a
 * phone; and what lets the four lines of the eleven sit in a laptop's window
 * (four photos, each as tall as it is wide, plus 25rem of names and spacing).
 */
const CARD_SIZE = "min-w-0 w-[min(calc((100cqw-1.75rem)/5),clamp(5.5rem,calc((100svh-25rem)/4),8.5rem))]";

const ROW = "flex justify-center gap-1 @lg:justify-around";

const PHOTO = "relative aspect-[8/9] overflow-hidden @lg:aspect-square";
const NAME = "truncate px-0.5 pt-0.5 text-center text-2xs font-semibold @lg:text-xs";
const SCORE = "relative pb-1 text-center font-mono text-2xl font-bold leading-none tabular-nums @lg:text-4xl";

const STATE_LABEL: Record<FixtureState, string> = {
  finished: "match finished",
  live: "playing now",
  upcoming: "still to play",
};

const MARKS = { C: "captain", V: "vice-captain", "3": "triple captain" };

/**
 * A manager's live gameweek as a team sheet: the eleven in formation, the
 * bench beneath, each card headed by what that player has scored. Tapping a
 * card opens where the points came from.
 */
export function LivePitch({
  rows,
  chip,
  byId,
  subbedIn,
}: {
  rows: LivePickRow[];
  chip: string | null;
  byId: Map<number, LivePlayer>;
  /** Players brought on by a provisional auto-sub. */
  subbedIn: Set<number>;
}) {
  // By element, not by row, so an open sheet follows each poll.
  const [open, setOpen] = useState<number | null>(null);
  const focus = rows.find((row) => row.element === open);
  const { starters, bench } = splitSquad(rows, chip);

  const card = (row: LivePickRow) => (
    <LiveCard
      key={row.element}
      row={row}
      player={byId.get(row.element)}
      broughtOn={subbedIn.has(row.element)}
      onOpen={() => setOpen(row.element)}
    />
  );

  return (
    <>
      <PitchFrame
        lines={pitchLines(starters, (element) => byId.get(element)?.position).map((line) => line.map(card))}
        bench={bench.map(card)}
      />
      {focus && <LiveSheet row={focus} player={byId.get(focus.element)} onDismiss={() => setOpen(null)} />}
    </>
  );
}

/** The pitch's shape before the picks arrive, so nothing below it jumps. */
export function LivePitchSkeleton() {
  const blank = (i: number) => (
    <div key={i} aria-hidden className={`${CARD_SIZE} overflow-hidden rounded-md bg-ink/60`}>
      <div className={PHOTO} />
      <div className={`${NAME} invisible`}>-</div>
      <div className={`${SCORE} invisible`}>0</div>
    </div>
  );
  const blanks = (count: number) => Array.from({ length: count }, (_, i) => blank(i));

  return <PitchFrame lines={[1, 4, 4, 2].map(blanks)} bench={blanks(4)} />;
}

function PitchFrame({ lines, bench }: { lines: React.ReactNode[][]; bench: React.ReactNode[] }) {
  return (
    // On phones the pitch runs to the screen's edges, as the planner's does.
    // Given the width, the bench moves from underneath to a column beside it.
    <div className="@container relative -mx-4 mt-8 max-w-[76rem] sm:mx-0">
      <div className="flex flex-col @5xl:flex-row">
        <div
          role="group"
          aria-label="Starting eleven"
          className="pitch isolate min-w-0 flex-1 px-1 py-4 sm:rounded-t-lg @lg:py-6 @5xl:rounded-l-lg @5xl:rounded-r-none"
        >
          <span aria-hidden className="pitch-box top-0 h-[14%] w-[44%]" />
          <span aria-hidden className="pitch-box top-0 h-[6%] w-[20%]" />
          <div className="relative z-10 flex flex-col gap-3 @lg:gap-5">
            {lines.map((line, i) => (
              <div key={i} className={ROW}>
                {line}
              </div>
            ))}
          </div>
        </div>
        <div
          role="group"
          aria-label="Bench"
          className="flex flex-col justify-center border border-t-0 border-line bg-ink-raised px-1 pb-3 pt-2 max-sm:border-x-0 sm:rounded-b-lg @5xl:w-44 @5xl:rounded-l-none @5xl:rounded-r-lg @5xl:border-l-0 @5xl:border-t"
        >
          <div className="kicker mb-2 text-center">Bench</div>
          <div className={`${ROW} @5xl:flex-col @5xl:items-center @5xl:gap-3`}>{bench}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * One player's card: photo on his club's colour, name, and the score at the
 * size the eye goes to first.
 */
function LiveCard({
  row,
  player,
  broughtOn,
  onOpen,
}: {
  row: LivePickRow;
  player: LivePlayer | undefined;
  broughtOn: boolean;
  onOpen: () => void;
}) {
  const name = player?.web_name ?? `Player ${row.element}`;
  const score = cardScore(row);
  const mark = armband(row);
  const bonus = row.provisionalBonus * Math.max(row.multiplier, 1);

  const label = [
    name,
    mark && MARKS[mark],
    broughtOn && "brought on",
    score === null ? "no score yet" : `${score} ${score === 1 ? "point" : "points"}`,
    bonus > 0 && `${bonus} of them provisional bonus`,
    STATE_LABEL[row.state],
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={label}
      className={`${CARD_SIZE} block overflow-hidden rounded-md bg-ink text-chalk shadow-[0_2px_6px_rgb(0_0_0/0.35)] transition-shadow hover:ring-2 hover:ring-white/60`}
    >
      <span className={`${PHOTO} block`} style={{ background: clubBackdrop(player?.team ?? "") }}>
        <PlayerPhoto playerCode={player?.code ?? null} name={name} fill className="!bg-transparent" />
        {/* Match state: lime while he is playing, minutes once it is over. */}
        <span className="absolute bottom-0.5 left-0.5 flex items-center gap-1 rounded-sm bg-ink/85 px-1 font-mono text-2xs tabular-nums">
          {row.state === "live" && <span className="size-1.5 bg-lime" />}
          {row.state === "upcoming" && row.minutes === 0 ? (
            <span className="text-dim">to play</span>
          ) : (
            <span className={row.state === "live" ? "text-lime" : "text-dim"}>{row.minutes}&apos;</span>
          )}
        </span>
        <span className="absolute right-0.5 top-0.5 flex flex-col items-end gap-1">
          {mark && (
            <span className="flex size-5 items-center justify-center rounded-full bg-ink font-mono text-2xs font-bold text-lime">
              {mark}
            </span>
          )}
          {broughtOn && <span className="rounded-sm bg-ink px-1 font-mono text-2xs font-bold text-lime">SUB</span>}
        </span>
      </span>
      <span className={`${NAME} block`}>{name}</span>
      <span className={`${SCORE} block ${score === null ? "text-faint" : score < 0 ? "text-flare" : ""}`}>
        {score ?? "–"}
        {bonus > 0 && <span className="absolute right-0.5 top-0 text-2xs text-lime">~{bonus}</span>}
      </span>
    </button>
  );
}
