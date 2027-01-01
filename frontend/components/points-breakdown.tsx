import type { PointsLine } from "@/lib/live";

/** What each of FPL's scoring identifiers is called on screen. */
const STAT_LABELS: Record<string, string> = {
  minutes: "Minutes played",
  goals_scored: "Goals",
  assists: "Assists",
  clean_sheets: "Clean sheet",
  goals_conceded: "Goals conceded",
  own_goals: "Own goals",
  penalties_saved: "Penalties saved",
  penalties_missed: "Penalties missed",
  yellow_cards: "Yellow card",
  red_cards: "Red card",
  saves: "Saves",
  bonus: "Bonus",
  defensive_contribution: "Defensive contributions",
};

/**
 * Where one player's gameweek points came from, and what they count for.
 *
 * Inputs: his scoring lines, BPS and any provisional bonus, `points` (which
 * already includes that bonus) and the manager's multiplier: 0 on the bench,
 * 2 or 3 with the armband.
 */
export function PointsBreakdown({
  lines,
  bps,
  provisionalBonus,
  points,
  multiplier,
}: {
  lines: PointsLine[];
  bps: number;
  provisionalBonus: number;
  points: number;
  multiplier: number;
}) {
  return (
    <>
      {lines.length === 0 && provisionalBonus === 0 ? (
        <p className="mt-2 text-sm text-dim">Nothing yet: no minutes, no points.</p>
      ) : (
        <table className="mt-3 w-full font-mono text-xs tabular-nums [&_td]:border-b [&_td]:border-line [&_td]:py-1.5 [&_th]:border-b [&_th]:border-line [&_th]:py-1.5 [&_th]:text-left [&_th]:font-normal [&_th]:text-dim">
          <tbody>
            {lines.map((line) => (
              <tr key={line.stat}>
                <th scope="row">{STAT_LABELS[line.stat] ?? line.stat.replaceAll("_", " ")}</th>
                <td className="text-right text-faint">{line.value}</td>
                <td className={`w-10 text-right font-bold ${line.points < 0 ? "text-flare" : "text-chalk"}`}>
                  {line.points > 0 ? `+${line.points}` : line.points}
                </td>
              </tr>
            ))}
            {provisionalBonus > 0 && (
              <tr>
                <th scope="row">Bonus, provisional</th>
                <td className="text-right text-faint">{bps} BPS</td>
                <td className="w-10 text-right font-bold text-lime">+{provisionalBonus}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      <p className="mt-3 flex justify-between font-mono text-sm">
        <span className="text-dim">
          {multiplier > 1 ? `${points} × ${multiplier}` : multiplier === 0 ? "On the bench" : "Total"}
        </span>
        <span className="font-bold text-chalk">{points * Math.max(multiplier, 1)}</span>
      </p>
    </>
  );
}
