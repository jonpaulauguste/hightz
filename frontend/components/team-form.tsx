import { Badge } from "@/components/crest";
import { formSummary, resultLetter } from "@/lib/match";
import type { ClubForm } from "@/lib/types";

/** Bars run to this many expected goals; anything above is drawn full. */
const SCALE = 3;

/**
 * A club's recent record in expected goals: what it created, what it allowed,
 * and what actually happened, match by match.
 *
 * Two bars per match on one scale, xG for in blue and against in orange (a
 * pair that stays distinct under every colour-blindness check), with the
 * numbers printed beside them so the colours never have to be decoded alone.
 * Used on the lineups page for both sides of a fixture, and on club pages.
 */
export function TeamForm({
  form,
  name,
  short,
  code,
  showHeader = true,
}: {
  form: ClubForm;
  name: string;
  short: string;
  code: number;
  showHeader?: boolean;
}) {
  return (
    <section>
      {showHeader && (
        <div className="flex items-center gap-2">
          <Badge teamCode={code} team={short} size={18} />
          <h3 className="font-semibold">{name}</h3>
        </div>
      )}
      <p className="mt-2 text-sm text-dim leading-relaxed">
        {formSummary(form)}; {form.season.cleanSheets} clean{" "}
        {form.season.cleanSheets === 1 ? "sheet" : "sheets"} in {form.season.played}.
      </p>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-dim" aria-label="Legend">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-1.5 w-3 rounded-sm" style={{ background: "var(--color-xg-for)" }} />
          xG created
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-1.5 w-3 rounded-sm" style={{ background: "var(--color-xg-against)" }} />
          xG allowed
        </li>
      </ul>

      <ol className="mt-2">
        {form.recent.map((match) => {
          const letter = resultLetter(match.goals, match.conceded);
          return (
            <li
              key={`${match.round}-${match.opponent}`}
              className="grid grid-cols-[2.25rem_3.25rem_2.75rem_1fr] items-center gap-2 border-b border-line py-1.5 font-mono text-[0.6875rem] tabular-nums"
            >
              <span className="text-faint">GW{match.round}</span>
              <span className="text-dim">
                {match.isHome ? match.opponent.toUpperCase() : match.opponent.toLowerCase()}
                <span className="text-faint"> {match.isHome ? "H" : "A"}</span>
              </span>
              <span className={letter === "W" ? "text-chalk" : letter === "L" ? "text-faint" : "text-dim"}>
                {letter} {match.goals}–{match.conceded}
              </span>
              <span className="space-y-0.5">
                <Bar value={match.xg} colour="var(--color-xg-for)" label="created" />
                <Bar value={match.xgc} colour="var(--color-xg-against)" label="allowed" />
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Bar({ value, colour, label }: { value: number; colour: string; label: string }) {
  return (
    <span className="flex items-center gap-2" title={`${value.toFixed(2)} xG ${label}`}>
      <span className="h-1.5 flex-1 bg-line">
        <span
          className="block h-full rounded-r-sm"
          style={{ width: `${Math.min(value / SCALE, 1) * 100}%`, background: colour }}
        />
      </span>
      <span className="w-8 text-right text-dim">{value.toFixed(2)}</span>
    </span>
  );
}
