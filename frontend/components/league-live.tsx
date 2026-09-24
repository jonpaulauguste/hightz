"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";

import { TeamBreakdown, type RosterPlayer } from "@/components/team-breakdown";
import type { LiveFixture, LiveStanding } from "@/lib/live";
import type { Gameweek } from "@/lib/types";
import { setLeagueId, useLeagueId } from "@/lib/use-league-id";
import { useTeamId } from "@/lib/use-team-id";

interface League {
  id: number;
  name: string;
  /** "x" is an invitational league someone created; "s" is a global one. */
  league_type?: string;
}

const isPrivate = (league: League) => league.league_type !== "s";

interface LivePayload {
  league: League;
  gameweek: number;
  updatedAt: string;
  fixtures: LiveFixture[];
  standings: LiveStanding[];
  truncated: boolean;
}

type Result<T> = { status: "ok"; data: T } | { status: "error"; message: string };

/** How often to re-ask while there is a match in progress. */
const REFRESH_MS = 60_000;

/**
 * The gameweek being played right now.
 *
 * Worked out from deadlines rather than from the `is_current` flag, because
 * that flag is baked into a static export that can be a few hours old — and
 * the few hours right after a deadline are exactly when it would be wrong.
 */
function currentGameweek(gameweeks: Gameweek[]): Gameweek | null {
  const now = Date.now();
  const passed = gameweeks.filter((gw) => Date.parse(gw.deadline_time) <= now);
  return passed.length > 0 ? passed[passed.length - 1] : null;
}

export function LeagueLive({
  gameweeks,
  roster,
}: {
  gameweeks: Gameweek[];
  roster: Record<number, RosterPlayer>;
}) {
  const teamId = useTeamId();
  const leagueId = useLeagueId();
  const [leagues, setLeagues] = useState<Result<League[]> | null>(null);
  const [live, setLive] = useState<Result<LivePayload> | null>(null);
  const [tick, setTick] = useState(0);
  const [manual, setManual] = useState("");

  const gameweek = useMemo(() => currentGameweek(gameweeks), [gameweeks]);

  // Which of your leagues to offer. Fetched from your entry, so nobody has to
  // go hunting for a league ID they have never needed before.
  useEffect(() => {
    if (teamId === null) return;
    const controller = new AbortController();

    fetch(`/api/entry/${encodeURIComponent(teamId)}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setLeagues({ status: "error", message: body.error ?? "Could not load your leagues." });
          return;
        }
        const classic = (body.entry?.leagues?.classic ?? []) as League[];

        // Leagues people made come before the global ones. "Overall" has
        // eleven million entries and a live table of its top fifty tells you
        // nothing; the league with your family in it is the point.
        const sorted = [...classic].sort(
          (a, b) => Number(isPrivate(b)) - Number(isPrivate(a)),
        );
        setLeagues({ status: "ok", data: sorted });

        // Open on the league you most likely came for, without waiting for a
        // click. An explicit choice always wins — this only fills a blank.
        const first = sorted.find(isPrivate);
        if (first) setLeagueId((current) => current ?? String(first.id));
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLeagues({ status: "error", message: "Could not reach the server." });
      });

    return () => controller.abort();
  }, [teamId]);

  useEffect(() => {
    if (leagueId === null || gameweek === null) return;
    const controller = new AbortController();

    fetch(`/api/league/${encodeURIComponent(leagueId)}/live/${gameweek.id}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setLive({ status: "error", message: body.error ?? "Could not load the league." });
          return;
        }
        setLive({ status: "ok", data: body as LivePayload });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLive({ status: "error", message: "Could not reach the server." });
      });

    return () => controller.abort();
  }, [leagueId, gameweek, tick]);

  const anyLive =
    live?.status === "ok" && live.data.fixtures.some((f) => f.started && !f.finished);

  // Only poll while something is actually happening. Refreshing a finished
  // gameweek every minute is a request nobody needed.
  useEffect(() => {
    if (!anyLive) return;
    const timer = setInterval(() => setTick((n) => n + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [anyLive]);

  function choose(id: string | null) {
    setLive(null);
    setLeagueId(id);
  }

  if (gameweek === null) {
    return (
      <p className="rule pt-6 text-dim">
        The season has not kicked off yet. Once Gameweek 1 starts, this is where the table
        lives.
      </p>
    );
  }

  return (
    <div>
      <LeaguePicker
        teamId={teamId}
        leagues={leagues}
        selected={leagueId}
        onSelect={choose}
        manual={manual}
        setManual={setManual}
      />

      {leagueId !== null && live === null && (
        <p className="mt-10 font-mono text-sm text-faint">Scoring the league…</p>
      )}

      {live?.status === "error" && (
        <div className="mt-10 border-l-2 border-flare pl-4">
          <p className="text-sm text-chalk">{live.message}</p>
          <button
            type="button"
            onClick={() => setTick((n) => n + 1)}
            className="link-rule mt-3 text-sm text-dim"
          >
            Try again
          </button>
        </div>
      )}

      {live?.status === "ok" && (
        <LiveTable
          payload={live.data}
          teamId={teamId}
          roster={roster}
          onRefresh={() => setTick((n) => n + 1)}
          polling={Boolean(anyLive)}
        />
      )}
    </div>
  );
}

function LeaguePicker({
  teamId,
  leagues,
  selected,
  onSelect,
  manual,
  setManual,
}: {
  teamId: string | null;
  leagues: Result<League[]> | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
  manual: string;
  setManual: (v: string) => void;
}) {
  const mine = leagues?.status === "ok" ? leagues.data : [];

  return (
    <section className="rule pt-4">
      {teamId === null ? (
        <p className="text-sm text-dim">
          <Link href="/squad" className="link-rule text-chalk">
            Connect your team
          </Link>{" "}
          and your leagues appear here automatically. Or paste a league ID below.
        </p>
      ) : leagues === null ? (
        <p className="font-mono text-sm text-faint">Looking up your leagues…</p>
      ) : leagues.status === "error" ? (
        <p className="text-sm text-flare">{leagues.message}</p>
      ) : mine.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="kicker">Your leagues</span>
          <div className="flex flex-wrap gap-y-2">
            {mine.map((league) => (
              <button
                key={league.id}
                type="button"
                onClick={() => onSelect(String(league.id))}
                aria-pressed={selected === String(league.id)}
                className={`font-display text-sm px-3 py-1.5 border -ml-px first:ml-0 transition-colors ${
                  selected === String(league.id)
                    ? "bg-lime text-ink border-lime font-semibold"
                    : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {league.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-dim">
          That team is not in any classic leagues yet. Paste a league ID below to look at
          someone else&apos;s.
        </p>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (/^\d{1,12}$/.test(manual.trim())) onSelect(manual.trim());
        }}
        className="mt-4 flex items-end gap-3"
      >
        <div>
          <label htmlFor="league-id" className="kicker block">
            Or a league ID
          </label>
          <input
            id="league-id"
            inputMode="numeric"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="314"
            className="mt-2 w-40 bg-ink-raised border border-line-bright px-3 py-1.5 font-mono text-sm tabular-nums placeholder:text-faint focus:border-lime focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="border border-line-bright px-3 py-1.5 font-display text-sm text-dim hover:text-chalk transition-colors"
        >
          Load
        </button>
      </form>
    </section>
  );
}

function LiveTable({
  payload,
  teamId,
  roster,
  onRefresh,
  polling,
}: {
  payload: LivePayload;
  teamId: string | null;
  roster: Record<number, RosterPlayer>;
  onRefresh: () => void;
  polling: boolean;
}) {
  const you = payload.standings.find((row) => String(row.entry) === teamId) ?? null;
  const started = payload.fixtures.some((f) => f.started);
  const [open, setOpen] = useState<number | null>(null);

  return (
    <div className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 className="font-display text-[clamp(1.5rem,3.5vw,2.5rem)] font-black tracking-[-0.03em] leading-none">
          {payload.league.name}
        </h2>
        <div className="flex items-center gap-4 font-mono text-xs text-faint">
          <span>GW{payload.gameweek}</span>
          {polling && (
            <span className="flex items-center gap-1.5 text-lime">
              <span className="h-1.5 w-1.5 bg-lime animate-pulse" aria-hidden />
              Live
            </span>
          )}
          <button type="button" onClick={onRefresh} className="link-rule hover:text-chalk">
            Refresh
          </button>
        </div>
      </div>

      {you?.score && <YourScore row={you} />}

      {payload.standings.length === 0 && (
        <p className="mt-8 text-dim">
          This league has no standings yet. Tables are published once a gameweek has been
          played, so a league created over the summer stays empty until then.
        </p>
      )}

      {payload.standings.length > 0 && !started && (
        <p className="mt-6 text-sm text-dim">
          Nothing has kicked off in this gameweek yet, so every score below is where the
          last one left off.
        </p>
      )}

      <div className={`mt-6 overflow-x-auto ${payload.standings.length === 0 ? "hidden" : ""}`}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line-bright">
              <th scope="col" className="kicker text-left py-2 pr-3 w-12">
                #
              </th>
              <th scope="col" className="kicker text-left py-2 pr-3">
                Team
              </th>
              <th scope="col" className="kicker text-right py-2 px-3 w-20">
                GW
              </th>
              <th scope="col" className="kicker text-right py-2 px-3 w-24">
                Total
              </th>
              <th scope="col" className="kicker text-left py-2 pl-3 w-40 hidden sm:table-cell">
                Progress
              </th>
            </tr>
          </thead>
          <tbody>
            {payload.standings.map((row) => (
              <Fragment key={row.entry}>
                <Row
                  row={row}
                  isYou={String(row.entry) === teamId}
                  open={open === row.entry}
                  onToggle={() => setOpen(open === row.entry ? null : row.entry)}
                />
                {open === row.entry && (
                  <tr className="border-b border-line">
                    <td colSpan={5}>
                      <TeamBreakdown entry={row.entry} gameweek={payload.gameweek} roster={roster} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {payload.truncated && (
        <p className="mt-4 font-mono text-xs text-faint">
          Showing the top {payload.standings.length}. Bigger leagues are cut off here rather
          than making a few hundred requests to score them.
        </p>
      )}

      <p className="mt-6 text-xs text-faint max-w-2xl leading-relaxed">
        Scores already include bonus, worked out from the BPS standings while the match is
        still on. <span className="text-lime">~3</span> means three of those points are
        our estimate and could still change. Auto-substitutions are not applied until the
        gameweek finalises, which is how the official game does it too.
      </p>
    </div>
  );
}

function YourScore({ row }: { row: LiveStanding }) {
  const score = row.score;
  if (!score) return null;

  return (
    <div className="mt-8 border-l-2 border-lime pl-5 py-1">
      <div className="kicker">Your gameweek</div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-8 gap-y-3">
        <div className="figure text-[clamp(3rem,9vw,5rem)]">{score.points}</div>
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <Stat label="League position" value={`${ordinal(row.livePosition)}`} />
          <Stat label="Total" value={row.liveTotal.toLocaleString("en-GB")} />
          <Stat
            label="Bonus"
            value={
              score.provisionalBonus > 0
                ? `${score.provisionalBonus} still provisional`
                : "all confirmed"
            }
          />
          <Stat label="On the bench" value={`${score.benchPoints}`} />
          {score.transferCost > 0 && <Stat label="Hit" value={`−${score.transferCost}`} />}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className="mt-1 font-mono text-lg tabular-nums">{value}</div>
    </div>
  );
}

function Row({
  row,
  isYou,
  open,
  onToggle,
}: {
  row: LiveStanding;
  isYou: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const score = row.score;

  return (
    <tr
      className={`border-b border-line ${isYou ? "bg-ink-raised" : ""} hover:bg-ink-raised transition-colors`}
    >
      <td className="py-2.5 pr-3 font-mono tabular-nums text-dim">
        <span className={isYou ? "text-lime" : ""}>{row.livePosition}</span>
        <Movement places={row.movement} />
      </td>

      <td className="py-2.5 pr-3 min-w-0">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className={`block max-w-full truncate text-left font-display font-semibold tracking-tight underline-offset-4 decoration-lime/70 hover:underline ${isYou ? "text-lime" : ""}`}
        >
          <span aria-hidden className="mr-1.5 inline-block font-mono text-[0.625rem] text-faint">
            {open ? "▾" : "▸"}
          </span>
          {row.entryName}
        </button>
        <div className="font-mono text-[0.625rem] text-faint truncate">{row.playerName}</div>
      </td>

      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
        {score ? (
          <>
            {score.points}
            {score.provisionalBonus > 0 && (
              <span
                className="ml-1 text-[0.625rem] text-lime"
                title={`${score.provisionalBonus} of these points are bonus the game has not applied yet`}
              >
                ~{score.provisionalBonus}
              </span>
            )}
          </>
        ) : (
          <span className="text-faint">{row.eventTotal}</span>
        )}
      </td>

      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-dim">
        {row.liveTotal.toLocaleString("en-GB")}
      </td>

      <td className="py-2.5 pl-3 hidden sm:table-cell">
        {score ? <Progress played={score.played} live={score.live} toPlay={score.toPlay} /> : null}
      </td>
    </tr>
  );
}

/**
 * Eleven blocks: done, on the pitch, still to come.
 *
 * The number that decides a Sunday-night argument is not the score, it is how
 * many players each of you has left.
 */
function Progress({ played, live, toPlay }: { played: number; live: number; toPlay: number }) {
  const blocks = [
    ...Array<string>(played).fill("bg-faint"),
    ...Array<string>(live).fill("bg-lime"),
    ...Array<string>(toPlay).fill("bg-line-bright"),
  ];

  return (
    <span
      className="flex items-center gap-px"
      title={`${played} played, ${live} playing, ${toPlay} to come`}
    >
      {blocks.map((tone, index) => (
        <span key={index} className={`h-3 w-1.5 ${tone}`} aria-hidden />
      ))}
      <span className="sr-only">
        {played} played, {live} playing, {toPlay} to come
      </span>
    </span>
  );
}

function Movement({ places }: { places: number }) {
  if (places === 0) return null;

  return (
    <span
      className={`ml-1.5 text-[0.625rem] ${places > 0 ? "text-rise" : "text-flare"}`}
      title={places > 0 ? `Up ${places}` : `Down ${-places}`}
    >
      {places > 0 ? "▲" : "▼"}
      {Math.abs(places)}
    </span>
  );
}

function ordinal(n: number): string {
  const suffix = ["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10];
  return `${n}${suffix}`;
}
