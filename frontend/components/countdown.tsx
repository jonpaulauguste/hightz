"use client";

import { useSyncExternalStore } from "react";

/* ---------------------------------------------------------------------------
   A single shared clock.

   Both countdowns on the page (masthead chip and home hero) subscribe to one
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

interface Remaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  passed: boolean;
}

function useCountdown(deadline: string): Remaining | null {
  const nowSeconds = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (nowSeconds === null) return null;

  const total = Math.floor(new Date(deadline).getTime() / 1000) - nowSeconds;
  if (total <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0, passed: true };

  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
    passed: false,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Compact countdown for the masthead. */
export function CountdownChip({
  deadline,
  gameweek,
}: {
  deadline: string;
  gameweek: string | null;
}) {
  const r = useCountdown(deadline);

  return (
    <div className="flex items-baseline gap-2 border border-line-bright px-2.5 py-1">
      <span className="kicker hidden sm:inline !text-[0.625rem]">
        {gameweek?.replace("Gameweek", "GW") ?? "Next"}
      </span>
      <span className="font-mono text-sm font-bold tabular-nums text-lime">
        {r === null ? (
          <span className="text-faint">--:--:--</span>
        ) : r.passed ? (
          "LIVE"
        ) : (
          `${r.days}d ${pad(r.hours)}:${pad(r.minutes)}:${pad(r.seconds)}`
        )}
      </span>
    </div>
  );
}

/**
 * The monumental countdown on the home page.
 *
 * This is the hero. Not a headline about the product — the number every
 * manager actually feels, set as large as the viewport allows.
 */
export function CountdownHero({ deadline }: { deadline: string }) {
  const r = useCountdown(deadline);

  if (r?.passed) {
    return <div className="figure text-[clamp(2.5rem,10vw,7rem)] text-lime">DEADLINE PASSED</div>;
  }

  const units: Array<[string, number | null]> = [
    ["days", r?.days ?? null],
    ["hrs", r?.hours ?? null],
    ["min", r?.minutes ?? null],
    ["sec", r?.seconds ?? null],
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
              {value === null ? "--" : pad(value)}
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
