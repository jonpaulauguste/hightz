import { fdrStyle } from "@/lib/fdr";
import type { TickerCell } from "@/lib/types";

/**
 * A team's next few fixtures as opponent codes on difficulty-coloured cells.
 *
 * Case carries home/away, the way fixture tickers have always done it:
 * `ARS` is home, `ars` is away. That frees the cell to spend all its colour on
 * difficulty, and it survives being shrunk to fit under a player card — an
 * H/A suffix would not.
 *
 * `highlight` rings the gameweek currently selected, so it is obvious which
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
  const height = compact ? "h-3.5" : "h-4";
  const text = compact ? "text-[0.5rem]" : "text-[0.5625rem]";

  return (
    <div className="flex gap-px w-full">
      {cells.map((fixtures, i) => {
        const isCurrent = highlight === i;

        if (fixtures.length === 0) {
          return (
            <span
              key={i}
              title="Blank gameweek — no fixture"
              className={`flex-1 ${height} grid place-items-center border border-dashed border-white/20 font-mono ${text} text-faint ${
                isCurrent ? "ring-1 ring-lime" : ""
              }`}
            >
              –
            </span>
          );
        }

        // A double gameweek stacks both fixtures in the same column, so the
        // extra game stays visible rather than being averaged away.
        return (
          <span
            key={i}
            title={fixtures
              .map(
                (f) =>
                  `GW+${i + 1} ${f.isHome ? "vs" : "at"} ${f.opponent} (difficulty ${f.difficulty})`,
              )
              .join(" · ")}
            className={`flex-1 flex flex-col gap-px ${isCurrent ? "ring-1 ring-lime" : ""}`}
          >
            {fixtures.map((fixture, j) => (
              <span
                key={j}
                className={`${fdrStyle(fixture.difficulty)} block ${
                  fixtures.length > 1 ? "h-1.5" : height
                } grid place-items-center font-mono ${text} font-bold leading-none tracking-tight`}
              >
                {fixtures.length > 1
                  ? null
                  : fixture.isHome
                    ? fixture.opponent.toUpperCase()
                    : fixture.opponent.toLowerCase()}
              </span>
            ))}
          </span>
        );
      })}
    </div>
  );
}
