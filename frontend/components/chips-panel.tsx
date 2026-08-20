"use client";

import { createLocalStore } from "@/lib/local-store";
import type { ChipRule, Gameweek, Rules } from "@/lib/types";

/**
 * Chip planning, as a row of pressable buttons under the pitch.
 *
 * Chip windows come from the API, not from memory: FPL now issues each chip
 * twice a season, once for gameweeks 1/2-19 and again for 20-38, and a chip
 * cannot be played outside its window. Hardcoding that would go stale the
 * moment the rules change again — as they did when the free-transfer cap moved
 * from two to five.
 *
 * Pressing a chip arms it for the gameweek currently selected on the pitch,
 * which is what makes this a planner: the chip and the squad you are planning
 * it around are the same view.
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
  wildcard: "Unlimited transfers, no points hit",
  freehit: "One-week squad, reverts after",
  bboost: "Your bench scores too",
  "3xc": "Captain scores triple",
};

export function ChipsPanel({
  rules,
  gameweeks,
  usedChips,
  selectedGameweek,
}: {
  rules: Rules;
  gameweeks: Gameweek[];
  /** Chip names the connected team has already played, from their history. */
  usedChips: string[];
  /** The gameweek the pitch is currently showing. */
  selectedGameweek: number;
}) {
  const plan = chipPlanStore.use();
  const freeTransfers = freeTransfersStore.use();

  const upcoming = gameweeks.filter((gw) => gw.finished === 0);
  const nextEvent = upcoming[0]?.id ?? 1;
  const used = new Set(usedChips);

  // A chip whose window has closed cannot be planned, so it is not offered —
  // an expired first-half wildcard in March is just noise.
  const available = rules.chips.filter(
    (chip) => chip.stop_event === null || chip.stop_event >= nextEvent,
  );

  function inWindow(chip: ChipRule, gameweek: number): boolean {
    return (
      (chip.start_event === null || gameweek >= chip.start_event) &&
      (chip.stop_event === null || gameweek <= chip.stop_event)
    );
  }

  function toggle(chip: ChipRule) {
    const key = String(chip.id);
    const next = { ...plan };
    if (next[key] === selectedGameweek) delete next[key];
    else next[key] = selectedGameweek;
    chipPlanStore.set(next);
  }

  return (
    <section className="mt-2">
      <div className="border border-line bg-ink-raised p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div className="kicker">Chips · GW{selectedGameweek}</div>
          <div className="flex items-center gap-3">
            <span className="kicker">Free transfers</span>
            <div className="flex">
              {Array.from({ length: rules.max_free_transfers + 1 }, (_, n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => freeTransfersStore.set(n)}
                  aria-pressed={freeTransfers === n}
                  className={`w-7 h-7 font-mono text-xs font-bold border -ml-px first:ml-0 transition-colors ${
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
        </div>

        <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
          {available.map((chip) => {
            const key = String(chip.id);
            const plannedFor = plan[key];
            const isUsed = used.has(chip.name);
            const playable = inWindow(chip, selectedGameweek);
            const armed = plannedFor === selectedGameweek;

            const disabled = isUsed || !playable;

            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => toggle(chip)}
                disabled={disabled}
                aria-pressed={armed}
                title={
                  isUsed
                    ? "Already played this season"
                    : !playable
                      ? `Only available GW${chip.start_event}–${chip.stop_event}`
                      : CHIP_BLURB[chip.name]
                }
                className={`px-3 py-2.5 border text-left transition-colors ${
                  armed
                    ? "bg-lime text-ink border-lime"
                    : disabled
                      ? "border-line text-faint cursor-not-allowed"
                      : "border-line-bright text-dim hover:text-chalk hover:border-faint"
                }`}
              >
                <span
                  className={`block font-display font-bold text-sm tracking-tight ${
                    isUsed ? "line-through" : ""
                  }`}
                >
                  {CHIP_LABELS[chip.name] ?? chip.name}
                </span>
                <span
                  className={`block font-mono text-[0.625rem] mt-0.5 ${
                    armed ? "text-ink/70" : "text-faint"
                  }`}
                >
                  {isUsed
                    ? "played"
                    : armed
                      ? `armed GW${selectedGameweek}`
                      : plannedFor !== undefined
                        ? `planned GW${plannedFor}`
                        : !playable
                          ? `GW${chip.start_event}–${chip.stop_event}`
                          : CHIP_BLURB[chip.name]}
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-xs text-faint leading-relaxed">
          Each chip comes twice a season, once per half. Pressing one plans it for the
          gameweek shown above — a note you keep, never sent to FPL. Free transfers are set
          by hand because FPL only shows that number to you when you are logged in.
        </p>
      </div>
    </section>
  );
}
