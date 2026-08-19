import { fdrStyle } from "@/lib/fdr";
import type { TickerCell } from "@/lib/types";

/**
 * A team's next few fixtures as a row of difficulty-coloured cells.
 *
 * The same visual language as the fixture ticker, shrunk to fit inside a
 * player card. Planning ahead is the whole point of the planner, and a squad
 * you cannot see the fixtures for is just a team sheet.
 *
 * `highlight` marks the gameweek currently selected, so it is obvious which
 * cell the projected points on the card refer to.
 */
export function FixtureStrip({
  cells,
  highlight,
  compact = false,
}: {
  /** One entry per gameweek. Empty array = blank, 2+ = double gameweek. */
  cells: TickerCell[][];
  highlight?: number;
  compact?: boolean;
}) {
  return (
    <div className="flex gap-px w-full">
      {cells.map((fixtures, i) => {
        const isCurrent = highlight === i;

        if (fixtures.length === 0) {
          return (
            <span
              key={i}
              title="Blank gameweek — no fixture"
              className={`flex-1 border border-dashed border-white/25 ${
                compact ? "h-2" : "h-3"
              } ${isCurrent ? "ring-1 ring-lime" : ""}`}
            />
          );
        }

        // A double gameweek shows both fixtures stacked in the same column, so
        // the extra game is visible rather than averaged away.
        return (
          <span
            key={i}
            title={fixtures
              .map((f) => `GW+${i + 1} ${f.isHome ? "vs" : "at"} ${f.opponent} (${f.difficulty})`)
              .join(" · ")}
            className={`flex-1 flex flex-col gap-px ${isCurrent ? "ring-1 ring-lime" : ""}`}
          >
            {fixtures.map((fixture, j) => (
              <span
                key={j}
                className={`${fdrStyle(fixture.difficulty)} block ${
                  compact ? (fixtures.length > 1 ? "h-1" : "h-2") : fixtures.length > 1 ? "h-1.5" : "h-3"
                }`}
              />
            ))}
          </span>
        );
      })}
    </div>
  );
}
