"use client";

import { Fragment, useEffect, useMemo, useState } from "react";

import { TeamBreakdown, type RosterPlayer } from "@/components/team-breakdown";
import { LiveNote } from "@/components/live-note";
import { Movement, ordinal, Progress } from "@/components/league-bits";
import type { LiveFixture, LiveStanding } from "@/lib/live";
import { currentGameweek, useLivePoll } from "@/lib/live-poll";
import type { Gameweek } from "@/lib/types";
import { H2HView, type H2HPayload } from "@/components/league-h2h";
import { type LeagueKind, setLeagueId, setLeagueKind, useLeagueId, useLeagueKind } from "@/lib/use-league-id";
import { useTeamId } from "@/lib/use-team-id";
import { loadEntry } from "@/lib/entry-cache";

interface League {
  id: number;
  name: string;
  /** "x" is an invitational league someone created; "s" is a global one. */
  league_type?: string;
  /** Your rank in it, as last published. */
  entry_rank?: number | null;
  kind: LeagueKind;
}

/** Managers per standings page, on FPL and here. */
const PAGE_SIZE = 50;

const isPrivate = (league: League) => league.league_type !== "s";

interface LivePayload {
  league: League;
  gameweek: number;
  updatedAt: string;
  fixtures: LiveFixture[];
  standings: LiveStanding[];
  truncated: boolean;
  /** Managers whose picks could not be fetched; they show their published total. */
  unscored?: number;
  /** Which fifty: page 2 is 51 to 100. */
  page?: number;
}

type Result<T> = { status: "ok"; data: T } | { status: "error"; message: string };

export function LeagueLive({
  gameweeks,
  roster,
}: {
  gameweeks: Gameweek[];
  roster: Record<number, RosterPlayer>;
}) {
  const teamId = useTeamId();
  const leagueId = useLeagueId();
  const kind = useLeagueKind();
  const [leagues, setLeagues] = useState<Result<League[]> | null>(null);
  const [manual, setManual] = useState("");

  const gameweek = useMemo(() => currentGameweek(gameweeks), [gameweeks]);

  // Which gameweek and page you are looking at, for this league only: a new
  // league opens on the current gameweek and its first page.
  const leagueKey = `${kind}:${leagueId}`;
  const [nav, setNav] = useState<{ key: string; gw: number | null; page: number }>({
    key: leagueKey,
    gw: null,
    page: 1,
  });
  const shownGw = nav.key === leagueKey && nav.gw !== null ? nav.gw : (gameweek?.id ?? null);
  const page = nav.key === leagueKey ? nav.page : 1;
  const go = (next: { gw?: number | null; page?: number }) =>
    setNav({ key: leagueKey, gw: next.gw !== undefined ? next.gw : shownGw, page: next.page ?? page });

  // Which of your leagues to offer. Fetched from your entry, so nobody has to
  // go hunting for a league ID they have never needed before.
  useEffect(() => {
    if (teamId === null) return;
    let current = true;

    loadEntry(teamId).then((loaded) => {
      if (!current) return;
      if (!loaded.ok) {
        setLeagues({ status: "error", message: loaded.message });
        return;
      }
      const body = loaded.body as {
        entry?: { leagues?: { classic?: Omit<League, "kind">[]; h2h?: Omit<League, "kind">[] } };
      };
      const classic = (body.entry?.leagues?.classic ?? []).map((l) => ({ ...l, kind: "classic" as const }));
      const h2h = (body.entry?.leagues?.h2h ?? []).map((l) => ({ ...l, kind: "h2h" as const }));

      // Leagues people made come before the global ones. "Overall" has
      // eleven million entries and a live table of its top fifty tells you
      // nothing; the league with your family in it is the point.
      const rank = (league: League) => (league.kind === "h2h" ? 1 : isPrivate(league) ? 0 : 2);
      const sorted = [...classic, ...h2h].sort((a, b) => rank(a) - rank(b));
      setLeagues({ status: "ok", data: sorted });

      // Open on the league you most likely came for, without waiting for a
      // click. An explicit choice always wins — this only fills a blank.
      const first = sorted.find((league) => league.kind === "classic" && isPrivate(league));
      if (first) {
        setLeagueId((chosen) => {
          if (chosen !== null) return chosen;
          setLeagueKind("classic");
          return String(first.id);
        });
      }
    });

    return () => {
      current = false;
    };
  }, [teamId]);

  const base =
    leagueId !== null && shownGw !== null
      ? kind === "h2h"
        ? `/api/h2h/${encodeURIComponent(leagueId)}/live/${shownGw}`
        : `/api/league/${encodeURIComponent(leagueId)}/live/${shownGw}`
      : null;
  const url = base !== null && kind === "classic" && page > 1 ? `${base}?page=${page}` : base;
  const live = useLivePoll<LivePayload | H2HPayload>(url, "Could not load the league.");

  function choose(id: string | null, chosenKind: LeagueKind = "classic") {
    setLeagueKind(chosenKind);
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

  const chosen =
    leagues?.status === "ok"
      ? (leagues.data.find((l) => String(l.id) === leagueId && l.kind === kind) ?? null)
      : null;
  const yourPage =
    kind === "classic" && chosen?.entry_rank ? Math.ceil(chosen.entry_rank / PAGE_SIZE) : null;
  const past = shownGw !== null && shownGw < gameweek.id;
  const payload = live.data;

  return (
    <div>
      <LeaguePicker
        teamId={teamId}
        leagues={leagues}
        selected={leagueId === null ? null : `${kind}:${leagueId}`}
        onSelect={choose}
        manual={manual}
        setManual={setManual}
      />

      {leagueId !== null && shownGw !== null && (
        <GameweekNav
          shown={shownGw}
          current={gameweek.id}
          onChange={(gw) => go({ gw: gw === gameweek.id ? null : gw })}
        />
      )}

      {url !== null && payload === null && live.error === null && (
        <p className="mt-10 font-mono text-sm text-faint">Scoring the league…</p>
      )}

      {payload === null && live.error !== null && (
        <div className="mt-10 border-l-2 border-flare pl-4">
          <p className="text-sm text-chalk">{live.error}</p>
          <button type="button" onClick={live.refresh} className="link-rule mt-3 text-sm text-dim">
            Try again
          </button>
        </div>
      )}

      {payload !== null && "matches" in payload && (
        <H2HView
          payload={payload}
          teamId={teamId}
          roster={roster}
          onRefresh={live.refresh}
          polling={live.live}
          retrying={live.error !== null}
          past={past}
        />
      )}

      {payload !== null && !("matches" in payload) && (
        <LiveTable
          payload={payload}
          teamId={teamId}
          roster={roster}
          onRefresh={live.refresh}
          polling={live.live}
          retrying={live.error !== null}
          past={past}
          page={page}
          yourPage={yourPage}
          onPage={(next) => go({ page: next })}
        />
      )}
    </div>
  );
}

/** Back through the gameweeks already played, and forward again to this one. */
function GameweekNav({
  shown,
  current,
  onChange,
}: {
  shown: number;
  current: number;
  onChange: (gameweek: number) => void;
}) {
  const button = "border border-line-bright px-2.5 py-1 font-mono text-xs text-dim hover:text-chalk";
  return (
    <nav aria-label="Gameweek" className="mt-6 flex items-center gap-2">
      {shown > 1 && (
        <button type="button" className={button} onClick={() => onChange(shown - 1)}>
          <span aria-hidden>‹ </span>GW{shown - 1}
        </button>
      )}
      <span className="px-2 font-mono text-sm tabular-nums text-chalk" aria-live="polite">
        Gameweek {shown}
      </span>
      {shown < current && (
        <>
          <button type="button" className={button} onClick={() => onChange(shown + 1)}>
            GW{shown + 1}
            <span aria-hidden> ›</span>
          </button>
          <button
            type="button"
            className="link-rule ml-2 font-mono text-xs text-faint hover:text-chalk"
            onClick={() => onChange(current)}
          >
            Back to live
          </button>
        </>
      )}
    </nav>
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
  /** `kind:id` of the league on screen. */
  selected: string | null;
  onSelect: (id: string | null, kind?: LeagueKind) => void;
  manual: string;
  setManual: (v: string) => void;
}) {
  const mine = leagues?.status === "ok" ? leagues.data : [];

  return (
    <section className="rule pt-4">
      {teamId === null ? (
        <p className="text-sm text-dim">
          Connect your team above and your leagues appear here. Or paste a league ID.
        </p>
      ) : leagues === null ? (
        <p className="font-mono text-sm text-faint">Looking up your leagues…</p>
      ) : leagues.status === "error" ? (
        <p className="text-sm text-flare">{leagues.message}</p>
      ) : mine.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="kicker">Your leagues</span>
          <div className="flex flex-wrap gap-y-2">
            {mine.map((league) => {
              const on = selected === `${league.kind}:${league.id}`;
              return (
                <button
                  key={`${league.kind}:${league.id}`}
                  type="button"
                  onClick={() => onSelect(String(league.id), league.kind)}
                  aria-pressed={on}
                  className={`font-display text-sm px-3 py-1.5 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors ${
                    on ? "bg-lime text-ink border-lime font-semibold" : "border-line-bright text-dim hover:text-chalk"
                  }`}
                >
                  {league.name}
                  {league.kind === "h2h" && (
                    <span className={`ml-1.5 font-mono text-[0.625rem] ${on ? "text-ink/70" : "text-faint"}`}>H2H</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-sm text-dim">
          That team is not in any leagues yet. Paste a league ID below to look at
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
  retrying,
  past,
  page,
  yourPage,
  onPage,
}: {
  payload: LivePayload;
  teamId: string | null;
  roster: Record<number, RosterPlayer>;
  onRefresh: () => void;
  polling: boolean;
  retrying: boolean;
  /** A gameweek already played: ranked on its own points, not the season. */
  past: boolean;
  page: number;
  /** The page your team is on, if you are in this league. */
  yourPage: number | null;
  onPage: (page: number) => void;
}) {
  const you = payload.standings.find((row) => String(row.entry) === teamId) ?? null;
  const started = payload.fixtures.some((f) => f.started);
  const [open, setOpen] = useState<number | null>(null);
  const offset = (page - 1) * PAGE_SIZE;

  // A past gameweek is its own contest: who scored most that week. The
  // season totals FPL publishes include every week since, so they are left
  // out rather than shown beside the wrong week.
  const rows = past
    ? [...payload.standings]
        .sort(
          (a, b) =>
            (b.score?.points ?? b.eventTotal) - (a.score?.points ?? a.eventTotal) || a.rank - b.rank,
        )
        .map((row, index) => ({ ...row, livePosition: offset + index + 1, movement: 0 }))
    : payload.standings;

  return (
    <div className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 className="font-display text-[clamp(1.5rem,3.5vw,2.5rem)] font-black tracking-[-0.03em] leading-none">
          {payload.league.name}
        </h2>
        <div className="flex items-center gap-4 font-mono text-xs text-faint">
          <span>GW{payload.gameweek}</span>
          {retrying && <span className="text-caution">Retrying…</span>}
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

      {you?.score && !past && <YourScore row={you} />}

      {payload.standings.length === 0 && (
        <p className="mt-8 text-dim">
          This league has no standings yet. Tables are published once a gameweek has been
          played, so a league created over the summer stays empty until then.
        </p>
      )}

      {payload.standings.length > 0 && !started && !past && (
        <p className="mt-6 text-sm text-dim">
          Nothing has kicked off in this gameweek yet, so every score below is where the
          last one left off.
        </p>
      )}

      <div tabIndex={0} className={`mt-6 overflow-x-auto ${payload.standings.length === 0 ? "hidden" : ""}`}>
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
              {!past && (
                <>
                  <th scope="col" className="kicker text-right py-2 px-3 w-24">
                    Total
                  </th>
                  <th scope="col" className="kicker text-left py-2 pl-3 w-40 hidden sm:table-cell">
                    Progress
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.entry}>
                <Row
                  row={row}
                  isYou={String(row.entry) === teamId}
                  open={open === row.entry}
                  onToggle={() => setOpen(open === row.entry ? null : row.entry)}
                  past={past}
                />
                {open === row.entry && (
                  <tr className="border-b border-line">
                    <td colSpan={past ? 3 : 5}>
                      <TeamBreakdown entry={row.entry} gameweek={payload.gameweek} roster={roster} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {(payload.truncated || page > 1) && (
        <nav aria-label="Standings pages" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs text-faint">
          <span>
            Managers {(offset + 1).toLocaleString("en-GB")}–{(offset + payload.standings.length).toLocaleString("en-GB")}
          </span>
          {page > 1 && (
            <button type="button" onClick={() => onPage(page - 1)} className="link-rule hover:text-chalk">
              Previous {PAGE_SIZE}
            </button>
          )}
          {payload.truncated && (
            <button type="button" onClick={() => onPage(page + 1)} className="link-rule hover:text-chalk">
              Next {PAGE_SIZE}
            </button>
          )}
          {yourPage !== null && yourPage !== page && (
            <button type="button" onClick={() => onPage(yourPage)} className="link-rule text-lime">
              Jump to you
            </button>
          )}
          {!past && <span>Live positions are re-ranked within these {PAGE_SIZE}.</span>}
        </nav>
      )}

      {(payload.unscored ?? 0) > 0 && (
        <p className="mt-2 font-mono text-xs text-caution">
          {payload.unscored} {payload.unscored === 1 ? "team" : "teams"} could not be scored live
          and show their last published total.
        </p>
      )}

      <LiveNote />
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
        <div className="figure text-[clamp(3rem,9vw,5rem)]">{score.gross}</div>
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
  past,
}: {
  row: LiveStanding;
  isYou: boolean;
  open: boolean;
  onToggle: () => void;
  past: boolean;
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

      {!past && (
        <>
          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-dim">
            {row.liveTotal.toLocaleString("en-GB")}
          </td>

          <td className="py-2.5 pl-3 hidden sm:table-cell">
            {score ? <Progress played={score.played} live={score.live} toPlay={score.toPlay} /> : null}
          </td>
        </>
      )}
    </tr>
  );
}
