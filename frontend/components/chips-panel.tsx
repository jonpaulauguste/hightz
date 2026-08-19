"use client";

import { createLocalStore } from "@/lib/local-store";
import type { ChipRule, Gameweek, Rules } from "@/lib/types";

/**
 * Chip and transfer planning.
 *
 * Chip windows come from the API, not from memory: FPL now issues each chip
 * twice a season, once for gameweeks 1/2-19 and again for 20-38, and a chip
 * cannot be played outside its window. Hardcoding that would go stale the
 * moment the rules change again — as they did when the free-transfer cap moved
 * from two to five.
 */

/** chip id -> the gameweek you intend to play it. */
type ChipPlan = Record<string, number | undefined>;

const chipPlanStore = createLocalStore<ChipPlan>("hightz.chips", {});
const freeTransfersStore = createLocalStore<number>("hightz.freeTransfers", 1);

const CHIP_LABELS: Record<string, string> = {
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};

const CHIP_BLURB: Record<string, string> = {
  wildcard: "Unlimited transfers this week, no points hit.",
  freehit: "A one-week squad that reverts afterwards.",
  bboost: "Your bench scores as well as your eleven.",
  "3xc": "Your captain scores triple instead of double.",
};

function windowLabel(chip: ChipRule): string {
  if (chip.start_event === null || chip.stop_event === null) return "Any gameweek";
  return `GW${chip.start_event}–${chip.stop_event}`;
}

export function ChipsPanel({
  rules,
  gameweeks,
  usedChips,
}: {
  rules: Rules;
  gameweeks: Gameweek[];
  /** Chip names the connected team has already played, from their history. */
  usedChips: string[];
}) {
  const plan = chipPlanStore.use();
  const freeTransfers = freeTransfersStore.use();

  const upcoming = gameweeks.filter((gw) => gw.finished === 0);
  const nextEvent = upcoming[0]?.id ?? 1;

  // A chip whose window has already closed cannot be planned, so it is not
  // offered — showing an expired first-half wildcard in March is just noise.
  const available = rules.chips.filter(
    (chip) => chip.stop_event === null || chip.stop_event >= nextEvent,
  );

  const used = new Set(usedChips);

  return (
    <section className="mt-10">
      <div className="rule pt-4 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="kicker">Free transfers</div>
          <p className="mt-1 text-xs text-faint max-w-xs leading-relaxed">
            FPL only shows this to you when you are logged in, so Hightz cannot read it.
            Set it yourself.
          </p>
        </div>

        <div className="flex items-center gap-1">
          {Array.from({ length: rules.max_free_transfers + 1 }, (_, n) => (
            <button
              key={n}
              type="button"
              onClick={() => freeTransfersStore.set(n)}
              aria-pressed={freeTransfers === n}
              className={`w-8 h-8 font-mono text-sm font-bold border -ml-px first:ml-0 transition-colors ${
                freeTransfers === n
                  ? "bg-lime text-ink border-lime"
                  : "border-line-bright text-dim hover:text-chalk"
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8">
        <div className="kicker">Chips</div>
        <p className="mt-1 text-xs text-faint leading-relaxed max-w-2xl">
          Each chip comes twice a season, once per half, and only inside its window. Pick
          the gameweek you are aiming for — this is a plan you keep, not something sent to
          FPL.
        </p>

        <ul className="mt-4 grid sm:grid-cols-2 gap-px bg-line">
          {available.map((chip) => {
            const key = String(chip.id);
            const planned = plan[key];
            const isUsed = used.has(chip.name);

            const options = upcoming.filter(
              (gw) =>
                (chip.start_event === null || gw.id >= chip.start_event) &&
                (chip.stop_event === null || gw.id <= chip.stop_event),
            );

            return (
              <li key={chip.id} className="bg-ink p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span
                    className={`font-display font-bold tracking-tight ${
                      isUsed ? "text-faint line-through" : ""
                    }`}
                  >
                    {CHIP_LABELS[chip.name] ?? chip.name}
                  </span>
                  <span className="font-mono text-[0.625rem] text-faint">
                    {windowLabel(chip)}
                  </span>
                </div>

                <p className="mt-1 text-xs text-dim leading-relaxed">
                  {isUsed ? "Already played this season." : CHIP_BLURB[chip.name]}
                </p>

                {!isUsed && (
                  <div className="mt-3 flex items-center gap-2">
                    <label htmlFor={`chip-${chip.id}`} className="kicker">
                      Plan for
                    </label>
                    <select
                      id={`chip-${chip.id}`}
                      value={planned ?? ""}
                      onChange={(e) =>
                        chipPlanStore.set({
                          ...plan,
                          [key]: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="select-flat bg-ink-raised border border-line-bright px-2 py-1 text-xs focus:border-lime focus:outline-none"
                    >
                      <option value="">Not planned</option>
                      {options.map((gw) => (
                        <option key={gw.id} value={gw.id}>
                          GW{gw.id}
                        </option>
                      ))}
                    </select>
                    {planned !== undefined && (
                      <span className="font-mono text-[0.625rem] text-lime">planned</span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
