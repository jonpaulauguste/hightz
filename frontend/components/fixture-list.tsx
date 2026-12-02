import { Badge } from "@/components/crest";
import { longDate, time } from "@/lib/format";
import type { Fixture } from "@/lib/types";

/**
 * Fixtures grouped by kickoff, as a results-page list rather than a card grid.
 *
 * Everything aligns to a single column rhythm: time, home, score/v, away. That
 * alignment is what makes a long list scannable — cards would break it.
 */
export function FixtureList({
  fixtures,
  badges,
  inProgress,
  badgeSize = 18,
}: {
  fixtures: Fixture[];
  /** short_name -> club asset code, for badges. Omit to render text only. */
  badges?: Record<string, number>;
  /** Fixture ids currently being played, drawn in the live colour. */
  inProgress?: Set<number>;
  /** Badge size in pixels. The home page draws them larger. */
  badgeSize?: number;
}) {
  const byDay = new Map<string, Fixture[]>();
  for (const fixture of fixtures) {
    const key = fixture.kickoff_time ? longDate(fixture.kickoff_time) : "Date to be confirmed";
    byDay.set(key, [...(byDay.get(key) ?? []), fixture]);
  }

  return (
    <div>
      {[...byDay].map(([day, dayFixtures]) => (
        <div key={day} className="rule pt-3 pb-1">
          <div className="kicker mb-2">{day}</div>
          <ul>
            {dayFixtures.map((f) => (
              <li
                key={f.id}
                className="grid grid-cols-[3.5rem_1fr_auto_1fr] items-center gap-3 py-2 border-b border-line last:border-0 hover:bg-ink-raised transition-colors"
              >
                <span className="font-mono text-xs text-faint tabular-nums">
                  {f.kickoff_time ? time(f.kickoff_time) : "TBC"}
                </span>
                <span className="flex items-center justify-end gap-2 font-display font-semibold text-sm tracking-tight">
                  {f.home}
                  <Badge teamCode={badges?.[f.home]} team={f.home} size={badgeSize} />
                </span>
                {/* A score exists from the first whistle, but the game
                    leaves a match "unfinished" until bonus is applied an hour
                    later. Keying the scoreline off `finished` meant a 3-0 still
                    showed as "v" all evening; it keys off the score itself. */}
                <span className="font-mono text-xs text-faint px-2">
                  {f.team_h_score !== null ? (
                    <span
                      className={`font-bold tabular-nums ${
                        inProgress?.has(f.id) ? "text-lime" : "text-chalk"
                      }`}
                    >
                      {f.team_h_score}–{f.team_a_score}
                    </span>
                  ) : (
                    "v"
                  )}
                </span>
                <span className="flex items-center gap-2 font-display font-semibold text-sm tracking-tight">
                  <Badge teamCode={badges?.[f.away]} team={f.away} size={badgeSize} />
                  {f.away}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
