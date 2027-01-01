"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { Badge } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { fill, OWNERSHIP } from "@/content/copy";
import { bandForRank, type Exposure, exposure, extremes, lockedGameweek, squadRows } from "@/lib/eo";
import { plannedPicks } from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import type { Eo, EoPlayerInfo, Gameweek } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { useTeamId } from "@/lib/use-team-id";

import { Net, SquadExposure, youMark } from "./squad-exposure";
import { TeamIdField } from "./team-id-field";

const CHIP_NAMES: Record<string, string> = {
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};

const ROWS = 30;

// Nothing re-renders the page just because a deadline passed.
const subscribe = () => () => {};

interface LoadedTeam {
  rank: number;
  picks: Array<{ element: number; multiplier: number }>;
  chip: string | null;
}

/** A manager's confirmed picks for a gameweek, with their overall rank. */
async function fetchTeam(id: string, gameweek: number): Promise<LoadedTeam> {
  const entryResponse = await fetch(`/api/entry/${id}`);
  const entry = await entryResponse.json();
  if (!entryResponse.ok) throw new Error(entry.error ?? OWNERSHIP.loadFailed);
  const picksResponse = await fetch(`/api/picks/${id}/${gameweek}`);
  const picks = await picksResponse.json();
  if (!picksResponse.ok) throw new Error(picks.error ?? OWNERSHIP.noPicks);
  return {
    rank: Number(entry.entry.summary_overall_rank),
    picks: picks.picks,
    chip: picks.active_chip ?? null,
  };
}

/** The outcome of the last load, and which team and gameweek it was for. */
interface Loaded {
  id: string;
  gameweek: number;
  attempt: number;
  team?: LoadedTeam;
  error?: string;
}

export function OwnershipBoard({
  eo,
  players,
  gameweeks,
  nextGameweek,
}: {
  eo: Eo;
  players: EoPlayerInfo[];
  gameweeks: Gameweek[];
  /** The gameweek the export's projected EO is for. */
  nextGameweek: number | null;
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const positions = useMemo(() => new Map(players.map((p) => [p.id, p.position])), [players]);
  const [bandKey, setBandKey] = useState<string | null>(null);
  const [chosenView, setChosenView] = useState<"current" | "planned" | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [rows, setRows] = useState(ROWS);
  const storedId = useTeamId();

  // The gameweek being played, by the clock: the page is built once a day, so
  // for hours after a deadline the export still calls it the next one.
  const builtLocked = gameweeks.find((gw) => gw.is_current === 1)?.id ?? null;
  const locked = useSyncExternalStore(
    subscribe,
    () => lockedGameweek(gameweeks, Date.now())?.id ?? null,
    () => builtLocked,
  );
  const upcoming = gameweeks.find((gw) => gw.id === (locked ?? 0) + 1)?.id ?? null;
  const now = useNow();
  const finished =
    now && now.currentEvent === locked
      ? now.currentEventFinished
      : Boolean(gameweeks.find((gw) => gw.id === locked)?.finished);

  useEffect(() => {
    if (storedId === null || locked === null) return;
    let current = true;
    const key = { id: storedId, gameweek: locked, attempt };
    fetchTeam(storedId, locked).then(
      (team) => {
        if (current) setLoaded({ ...key, team });
      },
      (error: unknown) => {
        if (current) setLoaded({ ...key, error: error instanceof Error ? error.message : OWNERSHIP.loadFailed });
      },
    );
    return () => {
      current = false;
    };
  }, [storedId, locked, attempt]);

  const mineNow = loaded && loaded.id === storedId && loaded.gameweek === locked ? loaded : null;
  const loading = storedId !== null && locked !== null && mineNow?.attempt !== attempt;

  // The team you have planned for the next deadline, straight from the
  // planner: the only place a transfer you made on the FPL site this week
  // can be known before the deadline.
  const storedPlan = planStore.use();
  const planned = useMemo((): LoadedTeam | null => {
    if (upcoming === null) return null;
    const picks = plannedPicks(storedPlan, upcoming, new Set(byId.keys()));
    if (!picks) return null;
    const rank = Number((storedPlan as { rank?: unknown }).rank);
    return { rank: Number.isInteger(rank) ? rank : 0, picks, chip: null };
  }, [storedPlan, upcoming, byId]);

  // The team that is playing, until its matches are over.
  const view =
    locked === null ? "planned" : upcoming === null ? "current" : (chosenView ?? (finished && planned ? "planned" : "current"));
  const team = view === "current" ? (mineNow?.team ?? null) : planned;
  const viewGameweek = view === "current" ? locked : upcoming;

  const rank = mineNow?.team?.rank || planned?.rank || 0;
  const autoBand = rank ? bandForRank(rank, eo.bands) : null;
  const band = eo.bands.find((b) => b.key === (bandKey ?? autoBand?.key)) ?? eo.bands[0];
  const mine = useMemo(() => new Map(team?.picks.map((p) => [p.element, p.multiplier * 100]) ?? []), [team]);

  // Next gameweek's projection exists between deadlines (see projectBand).
  // The team being played is compared with what has actually been counted.
  const projected =
    view === "planned" && upcoming === nextGameweek && Boolean(band?.players.some((p) => p.projected !== undefined));
  const eoGameweek = projected ? upcoming! : eo.gameweek;
  const waiting = view === "current" && locked !== null && eo.gameweek < locked;

  if (!band) return null;

  const squad = team ? squadRows(team.picks, band, positions, { projected }) : null;
  const threats = team ? extremes(exposure(team.picks, band, { projected }), 6).threats : [];
  const tableRows = projected
    ? [...band.players].sort((a, b) => (b.projected ?? b.eo) - (a.projected ?? a.eo))
    : band.players;
  const topCaptains = [...band.players].sort((a, b) => b.captain - a.captain).slice(0, 3);
  const chips = Object.entries(band.chips).filter(([name]) => name in CHIP_NAMES);

  const status = invalid
    ? OWNERSHIP.invalidId
    : loading
      ? OWNERSHIP.loading
      : (mineNow?.error ??
        (mineNow?.team
          ? fill(OWNERSHIP.rankLine, {
              rank: mineNow.team.rank.toLocaleString("en-GB"),
              band: bandForRank(mineNow.team.rank, eo.bands)?.label ?? "",
            })
          : null));

  const toggle = (on: boolean) =>
    `font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors ${
      on ? "bg-lime text-ink border-lime" : "border-line-bright text-dim hover:text-chalk"
    }`;

  return (
    <section className="mt-10">
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
        {locked !== null && upcoming !== null && (
          <div role="group" aria-label={OWNERSHIP.gameweekSwitch} className="flex flex-wrap">
            <button type="button" onClick={() => setChosenView("current")} aria-pressed={view === "current"} className={toggle(view === "current")}>
              {fill(finished ? OWNERSHIP.viewPlayed : OWNERSHIP.viewPlaying, { gameweek: locked })}
            </button>
            <button type="button" onClick={() => setChosenView("planned")} aria-pressed={view === "planned"} className={toggle(view === "planned")}>
              {fill(OWNERSHIP.viewPlanned, { gameweek: upcoming })}
            </button>
          </div>
        )}
        <div role="group" aria-label={OWNERSHIP.bandSwitch} className="flex flex-wrap">
          {eo.bands.map((b) => (
            <button
              key={b.key}
              type="button"
              onClick={() => {
                setBandKey(b.key);
                setRows(ROWS);
              }}
              aria-pressed={b.key === band.key}
              className={toggle(b.key === band.key)}
            >
              {b.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <TeamIdField
            action={OWNERSHIP.compare}
            onLoad={() => {
              setInvalid(false);
              setBandKey(null);
              setAttempt((n) => n + 1);
            }}
            onInvalid={() => setInvalid(true)}
          />
        </div>
        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          GW{eo.gameweek} · {band.sampled.toLocaleString("en-GB")} managers sampled
        </span>
      </div>

      {status && (
        <p role="status" className="mt-3 border-l-2 border-lime pl-3 text-sm text-dim">
          {status}
        </p>
      )}
      {waiting && (
        <p className="mt-3 border-l-2 border-caution pl-3 text-sm text-dim">
          {fill(OWNERSHIP.waiting, { gameweek: locked!, sample: eo.gameweek })}
        </p>
      )}

      {viewGameweek !== null && (
        <section aria-labelledby="your-squad" className="mt-12">
          <h2 id="your-squad" className="font-display text-2xl font-black tracking-[-0.03em]">
            {fill(OWNERSHIP.squad, { gameweek: viewGameweek })}
          </h2>
          {squad ? (
            <>
              <p className="mt-2 max-w-2xl text-sm text-dim">
                {view === "planned"
                  ? fill(OWNERSHIP.plannedNote, { gameweek: viewGameweek })
                  : fill(team!.chip === "freehit" ? OWNERSHIP.freeHitNote : OWNERSHIP.yourTeamNote, {
                      gameweek: viewGameweek,
                    })}
              </p>
              <div className="grid grid-cols-1 gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <SquadExposure {...squad} byId={byId} eoLabel={`GW${eoGameweek} EO`} />
                <div className="xl:mt-5">
                  <ExposureList
                    title={OWNERSHIP.threats}
                    blurb={OWNERSHIP.threatsBlurb}
                    rows={threats}
                    byId={byId}
                    eoLabel={`GW${eoGameweek} EO`}
                  />
                </div>
              </div>
            </>
          ) : view === "planned" ? (
            <p className="mt-2 max-w-2xl text-sm text-dim">
              {fill(OWNERSHIP.noPlan, { gameweek: viewGameweek })}{" "}
              <Link href="/planner" className="link-rule text-chalk">
                {OWNERSHIP.openPlanner}
              </Link>
            </p>
          ) : (
            storedId === null && (
              <p className="mt-2 max-w-2xl text-sm text-dim">{fill(OWNERSHIP.noTeam, { gameweek: viewGameweek })}</p>
            )
          )}
        </section>
      )}

      <div className="mt-14 grid gap-x-12 gap-y-4 sm:grid-cols-2 max-w-4xl">
        <Facts
          label="Most captained"
          items={topCaptains.map((p) => [byId.get(p.id)?.name ?? `#${p.id}`, `${p.captain.toFixed(0)}%`])}
        />
        <Facts
          label="Chips played"
          items={chips.length ? chips.map(([name, share]) => [CHIP_NAMES[name], `${share.toFixed(0)}%`]) : [["None", "—"]]}
        />
      </div>

      <section className="mt-14">
        <h2 className="kicker">{OWNERSHIP.table}</h2>
        {projected && (
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-faint">
            {fill(OWNERSHIP.projectedNote, { next: eoGameweek, sample: eo.gameweek })}
          </p>
        )}
        <div tabIndex={0} className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse">
            <thead>
              <tr>
                <Th align="left">Player</Th>
                <Th align="left">{projected ? `GW${eoGameweek} EO, projected` : `GW${eoGameweek} EO`}</Th>
                {projected && <Th>GW{eo.gameweek} EO</Th>}
                <Th>Owned</Th>
                <Th>{projected ? "Picked" : "Starting"}</Th>
                <Th>Captain</Th>
                {team && <Th>You</Th>}
              </tr>
            </thead>
            <tbody>
              {tableRows.slice(0, rows).map((row) => {
                const player = byId.get(row.id);
                const you = mine.get(row.id);
                const share = projected ? (row.projected ?? row.eo) : row.eo;
                return (
                  <tr key={row.id} className="hover:bg-ink-raised transition-colors">
                    <th scope="row" className="py-2 pr-4 border-b border-line text-left">
                      <span className="flex items-center gap-2">
                        <Badge teamCode={player?.teamCode} team={player?.team ?? ""} size={14} />
                        <PlayerLink id={row.id} className="font-display text-sm font-semibold tracking-tight">
                          {player?.name ?? `#${row.id}`}
                        </PlayerLink>
                        <span className="font-mono text-2xs text-faint">
                          {player?.team} · {player?.position}
                        </span>
                      </span>
                    </th>
                    <td className="py-2 pr-4 border-b border-line w-[40%]">
                      <span className="flex items-center gap-3">
                        <span className="h-1.5 flex-1 bg-line">
                          <span
                            className="block h-full bg-data"
                            style={{ width: `${Math.min(share / 2, 100)}%` }}
                          />
                        </span>
                        <span className="w-12 text-right font-mono text-sm font-bold tabular-nums">
                          {share.toFixed(0)}%
                        </span>
                      </span>
                    </td>
                    {projected && <Td>{row.eo.toFixed(0)}%</Td>}
                    <Td>{row.owned.toFixed(0)}%</Td>
                    <Td>{(projected ? (row.selected ?? row.starting) : row.starting).toFixed(0)}%</Td>
                    <Td>{row.captain.toFixed(0)}%</Td>
                    {team && (
                      <Td strong={you !== undefined && you > 0}>
                        {you === undefined ? "—" : youMark(you)}
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {band.players.length > rows && (
          <button
            type="button"
            onClick={() => setRows(rows + ROWS)}
            className="mt-4 font-mono text-xs px-3 py-1.5 border border-line-bright text-dim hover:text-chalk hover:border-lime transition-colors"
          >
            Show {Math.min(ROWS, band.players.length - rows)} more
          </button>
        )}
      </section>
    </section>
  );
}

function Facts({ label, items }: { label: string; items: Array<[string, string]> }) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <ul className="mt-2 space-y-1">
        {items.map(([name, value]) => (
          <li key={name} className="flex justify-between gap-4 border-b border-line py-1 text-sm">
            <span>{name}</span>
            <span className="font-mono tabular-nums text-dim">{value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ExposureList({
  title,
  blurb,
  rows,
  byId,
  eoLabel,
}: {
  title: string;
  blurb: string;
  rows: Exposure[];
  byId: Map<number, EoPlayerInfo>;
  /** "EO", or "GW6 EO" when the numbers are next week's projection. */
  eoLabel: string;
}) {
  return (
    <div>
      <h3 className="font-display text-lg font-bold tracking-tight">{title}</h3>
      <p className="mt-1 text-sm text-dim">{blurb}</p>
      <ul className="mt-3">
        {rows.map((row) => {
          const player = byId.get(row.id);
          return (
            <li key={row.id} className="flex items-baseline justify-between gap-3 border-b border-line py-2 text-sm">
              <span className="min-w-0 truncate">
                <PlayerLink id={row.id} className="font-semibold">
                  {player?.name ?? `#${row.id}`}
                </PlayerLink>
                <span className="ml-2 font-mono text-2xs text-faint">
                  {player?.team} ·{" "}
                  <span className={row.owned && row.mine === 0 ? "text-caution" : ""}>{yourRole(row)}</span> · them{" "}
                  {row.eo.toFixed(0)}% {eoLabel}
                </span>
              </span>
              <Net value={row.net} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** How you have him, in words: a percentage is meaningless for your own team. */
function yourRole(row: Exposure): string {
  if (!row.owned) return "not in your team";
  if (row.mine === 0) return "on your bench";
  if (row.mine >= 300) return "your triple captain";
  if (row.mine === 200) return "your captain";
  return "in your eleven";
}

function Th({ children, align = "right" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th scope="col" className={`${align === "left" ? "text-left" : "text-right"} py-2 px-2 first:pl-0 border-b border-line whitespace-nowrap`}>
      <span className="kicker">{children}</span>
    </th>
  );
}

function Td({ children, strong = false }: { children: React.ReactNode; strong?: boolean }) {
  return (
    <td className={`text-right py-2 px-2 border-b border-line font-mono text-sm tabular-nums whitespace-nowrap ${strong ? "text-chalk font-bold" : "text-dim"}`}>
      {children}
    </td>
  );
}
