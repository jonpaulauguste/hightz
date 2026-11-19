"use client";

import { CountdownHero, type Deadline, nextDeadline, useNowSeconds } from "@/components/countdown";
import { HOME, fill } from "@/content/copy";
import { longDate, time, ukZoneLabel } from "@/lib/format";

/** The first match of a gameweek, for the line under the clock. */
export interface FirstKickoff {
  home: string;
  away: string;
}

/**
 * The home page's opening block.
 *
 * A client component so the whole thing — heading, clock and sentence — agrees
 * on which gameweek is next. Deriving the heading on the server from a static
 * flag while the clock derived its own answer in the browser is how you end up
 * with "Gameweek 1" above a countdown to Gameweek 2.
 */
export function DeadlineHero({
  gameweeks,
  firstKickoff,
}: {
  gameweeks: Deadline[];
  firstKickoff: Record<number, FirstKickoff>;
}) {
  const nowSeconds = useNowSeconds();
  const gameweek = nowSeconds === null ? null : nextDeadline(gameweeks, nowSeconds);
  const kickoff = gameweek ? firstKickoff[gameweek.id] : undefined;
  // Once the clock is known and no deadline is left, the season is done —
  // not "--:--" under a kicker that says "Season · Deadline".
  const over = gameweeks.length === 0 || (nowSeconds !== null && gameweek === null);

  return (
    <section className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-8 sm:pt-12 pb-10">
      {/* The page's h1: styled as a kicker, but it is what the page is about. */}
      <h1 className="kicker">
        {over ? "Season" : fill(HOME.deadlineKicker, { gameweek: gameweek?.name ?? "Next" })}
      </h1>

      <div className="mt-4 sm:mt-6">
        {!over ? (
          <CountdownHero gameweeks={gameweeks} />
        ) : (
          <div className="figure text-[clamp(3rem,10vw,7rem)] text-dim">SEASON OVER</div>
        )}
      </div>

      {/* Suppressed because the server cannot know the reader's clock, so this
          sentence is deliberately absent until hydration rather than wrong. */}
      <p className="mt-7 max-w-2xl text-base sm:text-lg leading-snug text-dim min-h-[3.5rem]">
        {gameweek && (
          <>
            <span className="text-chalk font-semibold">
              {longDate(gameweek.deadline_time)}, {time(gameweek.deadline_time)}{" "}
              {ukZoneLabel(gameweek.deadline_time)}.
            </span>{" "}
            {kickoff
              ? fill(HOME.deadlineLine, { kickoff: `${kickoff.home} v ${kickoff.away}` })
              : HOME.deadlineNoFixtures}
          </>
        )}
      </p>
    </section>
  );
}
