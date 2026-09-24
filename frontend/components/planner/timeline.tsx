"use client";

import { shortDate } from "@/lib/format";
import { CHIP_LABELS, type WeekState } from "@/lib/plan";

/**
 * The plan at a glance: one column per gameweek, each with its projected
 * points, its transfers and hits, and any chip. Choosing a column is how you
 * move through the plan — the pitch below always shows the chosen week.
 */
export function Timeline({
  states,
  deadlines,
  active,
  onSelect,
}: {
  states: WeekState[];
  deadlines: string[];
  active: number;
  onSelect: (index: number) => void;
}) {
  const total = states.reduce((sum, s) => sum + s.xp, 0);

  return (
    <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1">
      {states.map((state, index) => {
        const selected = index === active;
        const issues = state.problems.length > 0;
        return (
          <button
            key={state.gameweek}
            type="button"
            onClick={() => onSelect(index)}
            aria-pressed={selected}
            className={`min-w-[5.25rem] flex-1 border px-2.5 py-2.5 text-left transition-colors ${
              selected ? "border-lime bg-ink-raised" : "border-line hover:border-line-bright"
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className={`font-mono text-xs ${selected ? "text-lime" : "text-dim"}`}>
                GW{state.gameweek}
              </span>
              {issues && (
                <span className="size-1.5 rounded-full bg-flare" aria-label="This week has a problem" />
              )}
            </div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums leading-none">
              {state.xp.toFixed(1)}
            </div>
            <div className="mt-1.5 font-mono text-[0.625rem] text-faint tabular-nums">
              {state.made}/{state.chip === "wildcard" || state.chip === "freehit" ? "∞" : state.freeTransfers} FT
              {state.hitPoints > 0 && <span className="text-flare"> −{state.hitPoints}</span>}
            </div>
            <div className="mt-0.5 truncate font-mono text-[0.625rem]">
              {state.chip ? (
                <span className="text-lime">{CHIP_LABELS[state.chip]}</span>
              ) : (
                <span className="text-faint">{deadlines[index] ? shortDate(deadlines[index]) : ""}</span>
              )}
            </div>
          </button>
        );
      })}
      <div className="min-w-[4.75rem] border border-dashed border-line px-2.5 py-2.5">
        <div className="font-mono text-xs text-faint">Total</div>
        <div className="mt-1 font-mono text-xl font-bold tabular-nums leading-none text-lime">
          {total.toFixed(1)}
        </div>
        <div className="mt-1.5 font-mono text-[0.625rem] text-faint">after hits</div>
      </div>
    </div>
  );
}
