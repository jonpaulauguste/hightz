"use client";

import { useSyncExternalStore } from "react";

/* ---------------------------------------------------------------------------
   A single shared clock.

   Both countdowns on the page (sidebar chip and home hero) subscribe to one
   interval rather than starting their own, and the interval only runs while
   something is actually listening.

   Modelled as an external store because that is exactly what it is — a value
   living outside React that React needs to read. The alternative, setState
   inside an effect, causes a cascading render on mount.
--------------------------------------------------------------------------- */

let currentSecond = Math.floor(Date.now() / 1000);
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  if (timer === null) {
    timer = setInterval(() => {
      currentSecond = Math.floor(Date.now() / 1000);
      for (const l of listeners) l();
    }, 1000);
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

// Truncated to whole seconds so repeated calls within one render pass return
// an identical value, which is what useSyncExternalStore requires.
const getSnapshot = () => currentSecond;

// null on the server: remaining time depends on the reader's clock, so there
// is no correct value to prerender. Rendering one would only guarantee a
// hydration mismatch.
const getServerSnapshot = () => null;

/**
 * The shared clock, in whole seconds. Null on the server.
 *
 * Exported so anything that needs to know what time it is — which gameweek is
 * next, whether a deadline has passed — reads the same cached value rather
 * than starting its own interval. The caching matters: `useSyncExternalStore`
 * requires two calls in one render to agree, and `Date.now()` does not.
 */
export function useNowSeconds(): number | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

interface Remaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/** Just enough of a gameweek to count down to it. */
export interface Deadline {
  id: number;
  name: string;
  deadline_time: string;
}

/**
 * The next deadline that has not passed.
 *
 * Chosen from the whole fixture calendar on every tick rather than from the
 * `is_next` flag in the static export. That flag is only correct until the
 * pipeline next runs — the moment a deadline passes, a build from an hour ago
 * is pointing at a gameweek you can no longer make transfers for. Reading the
 * dates directly means the clock rolls onto the following gameweek by itself,
 * the second the current one locks.
 */
export function nextDeadline(gameweeks: Deadline[], nowSeconds: number): Deadline | null {
  let soonest: Deadline | null = null;
  let soonestAt = Infinity;

  for (const gameweek of gameweeks) {
    const at = Date.parse(gameweek.deadline_time) / 1000;
    if (!Number.isFinite(at) || at <= nowSeconds) continue;
    if (at < soonestAt) {
      soonest = gameweek;
      soonestAt = at;
    }
  }

  return soonest;
}

function useNextDeadline(gameweeks: Deadline[]): {
  gameweek: Deadline | null;
  remaining: Remaining | null;
} {
  const nowSeconds = useNowSeconds();
  if (nowSeconds === null) return { gameweek: null, remaining: null };

  const gameweek = nextDeadline(gameweeks, nowSeconds);
  if (!gameweek) return { gameweek: null, remaining: null };

  const total = Math.max(0, Math.floor(Date.parse(gameweek.deadline_time) / 1000) - nowSeconds);

  return {
    gameweek,
    remaining: {
      days: Math.floor(total / 86400),
      hours: Math.floor((total % 86400) / 3600),
      minutes: Math.floor((total % 3600) / 60),
      seconds: total % 60,
    },
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Compact countdown for the sidebar and the phone header. */
export function CountdownChip({ gameweeks }: { gameweeks: Deadline[] }) {
  const { gameweek, remaining } = useNextDeadline(gameweeks);

  return (
    <div className="flex items-baseline gap-2 rounded-md border border-line-bright px-2.5 py-1">
      <span className="kicker hidden sm:inline !text-[0.625rem]">
        {gameweek?.name.replace("Gameweek", "GW") ?? "Next"}
      </span>
      <span className="font-mono text-sm font-bold tabular-nums text-lime">
        {remaining === null ? (
          <span className="text-faint">--:--:--</span>
        ) : (
          `${remaining.days}d ${pad(remaining.hours)}:${pad(remaining.minutes)}:${pad(remaining.seconds)}`
        )}
      </span>
    </div>
  );
}

/**
 * A two-digit figure whose digits drop in when they change.
 *
 * Each digit is keyed by position and value, so React remounts only the
 * digits that changed and their CSS entrance (.hz-digit) plays; the rest do
 * not move. Screen readers get the whole number once, not two loose digits.
 */
function Digits({ value }: { value: string }) {
  return (
    <span>
      <span className="sr-only">{value}</span>
      {[...value].map((digit, i) => (
        <span key={`${i}-${digit}`} aria-hidden className="hz-digit">
          {digit}
        </span>
      ))}
    </span>
  );
}

/**
 * The monumental countdown on the home page.
 *
 * This is the hero. Not a headline about the product — the number every
 * manager actually feels, set as large as the viewport allows.
 */
export function CountdownHero({ gameweeks }: { gameweeks: Deadline[] }) {
  const { remaining } = useNextDeadline(gameweeks);

  const units: Array<[string, number | null]> = [
    ["days", remaining?.days ?? null],
    ["hrs", remaining?.hours ?? null],
    ["min", remaining?.minutes ?? null],
    ["sec", remaining?.seconds ?? null],
  ];

  return (
    /* Phones get a 2x2 grid: four units on one line cannot fit 390px at a size
       worth calling monumental, and shrinking the type to fit would throw away
       the whole point of this block. From `sm` up it becomes one row. */
    <div
      className="grid grid-cols-4 gap-x-3 sm:flex sm:items-start sm:gap-[clamp(0.6rem,2vw,1.6rem)]"
      role="timer"
    >
      {units.map(([label, value], i) => (
        <div key={label} className="flex items-start sm:gap-[clamp(0.6rem,2vw,1.6rem)]">
          <div>
            <div
              className="figure text-[clamp(2.75rem,11vw,6.5rem)] text-chalk"
              suppressHydrationWarning
            >
              {value === null ? "--" : <Digits value={pad(value)} />}
            </div>
            <div className="kicker mt-2 sm:mt-3">{label}</div>
          </div>

          {/* Separator: two hairline squares rather than a typographic colon,
              which renders as a pair of soft blobs at this size. Dropped on
              phones, where the grid already does the separating. */}
          {i < units.length - 1 && (
            <div
              aria-hidden
              className="hidden sm:flex flex-col justify-center gap-[clamp(0.4rem,1.1vw,0.8rem)] h-[clamp(2.35rem,9.35vw,5.5rem)] select-none"
            >
              <span className="block size-[clamp(0.2rem,0.45vw,0.35rem)] bg-line-bright" />
              <span className="block size-[clamp(0.2rem,0.45vw,0.35rem)] bg-line-bright" />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
