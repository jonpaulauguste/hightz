"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { fill, OWNERSHIP } from "@/content/copy";
import { bandForRank, type Exposure, exposure, extremes } from "@/lib/eo";
import { plannedPicks } from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import type { Eo, EoPlayerInfo } from "@/lib/types";
import { useTeamId } from "@/lib/use-team-id";

import { TeamIdField } from "./team-id-field";

const CHIP_NAMES: Record<string, string> = {
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};

const ROWS = 30;

interface LoadedTeam {
  name: string;
  rank: number;
  picks: Array<{ element: number; multiplier: number }>;
  chip: string | null;
  /** Your planner team for the next deadline, or the last confirmed one. */
  source: "plan" | "confirmed";
}

/** A manager's confirmed picks for a gameweek, with their name and rank. */
async function fetchTeam(id: string, gameweek: number): Promise<LoadedTeam> {
  const entryResponse = await fetch(`/api/entry/${id}`);
  const entry = await entryResponse.json();
  if (!entryResponse.ok) throw new Error(entry.error ?? "Could not load that team.");
  const picksResponse = await fetch(`/api/picks/${id}/${gameweek}`);
  const picks = await picksResponse.json();
  if (!picksResponse.ok) throw new Error(picks.error ?? OWNERSHIP.noPicks);
  return {
    name: entry.entry.name,
    rank: Number(entry.entry.summary_overall_rank),
    picks: picks.picks,
    chip: picks.active_chip ?? null,
    source: "confirmed",
  };
}

export function OwnershipBoard({
  eo,
  players,
  nextGameweek,
}: {
  eo: Eo;
  players: EoPlayerInfo[];
  /** The next deadline's gameweek, for the team you have planned. */
  nextGameweek: number | null;
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const [bandKey, setBandKey] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<LoadedTeam | null>(null);
  const [preferConfirmed, setPreferConfirmed] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [rows, setRows] = useState(ROWS);
  const storedId = useTeamId();

  // The team you have planned for the next deadline, straight from the
  // planner: the only place a transfer you made on the FPL site this week
  // can be known before the deadline. Used whenever there is one.
  const storedPlan = planStore.use();
  const planned = useMemo((): LoadedTeam | null => {
    if (nextGameweek === null) return null;
    const picks = plannedPicks(storedPlan, nextGameweek, new Set(byId.keys()));
    if (!picks) return null;
    const rank = Number((storedPlan as { rank?: unknown }).rank);
    return { name: "", rank: Number.isInteger(rank) ? rank : 0, picks, chip: null, source: "plan" };
  }, [storedPlan, nextGameweek, byId]);

  const team = preferConfirmed || !planned ? confirmed : planned;
  const autoBand = team?.rank ? bandForRank(team.rank, eo.bands) : null;
  const band = eo.bands.find((b) => b.key === (bandKey ?? autoBand?.key)) ?? eo.bands[0];
  const mine = useMemo(() => new Map(team?.picks.map((p) => [p.element, p.multiplier]) ?? []), [team]);
  // Next gameweek's projection exists between deadlines (see projectBand).
  // A planned team is compared with it; last week's confirmed team with what
  // actually counted last week.
  const projected = nextGameweek !== null && Boolean(band?.players.some((p) => p.projected !== undefined));
  const forward = team?.source === "plan" && projected;
  const split = useMemo(
    () => (team && band ? extremes(exposure(team.picks, band, { projected: forward }), 6) : null),
    [team, band, forward],
  );

  // A team ID saved anywhere on the site loads here on arrival, so nobody
  // types it twice. It doesn't take over from a planned team: that stays the
  // default, with this one a click away, exactly as if loaded by hand.
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (storedId === null || autoLoaded.current) return;
    autoLoaded.current = true;
    fetchTeam(storedId, eo.gameweek)
      .then((loaded) => setConfirmed(loaded))
      .catch(() => {
        // Left for the reader to load by hand, where any error is shown.
      });
  }, [storedId, eo.gameweek]);

  if (!band) return null;

  async function load(id: string) {
    setStatus("Loading your team…");
    try {
      const loaded = await fetchTeam(id, eo.gameweek);
      const rank = loaded.rank;
      setConfirmed(loaded);
      setPreferConfirmed(true);
      setBandKey(null);
      const near = bandForRank(rank, eo.bands);
      setStatus(fill(OWNERSHIP.rankLine, { rank: rank.toLocaleString("en-GB"), band: near?.label ?? "" }));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not load that team.");
    }
  }

  const tableRows = projected
    ? [...band.players].sort((a, b) => (b.projected ?? b.eo) - (a.projected ?? a.eo))
    : band.players;
  const topCaptains = [...band.players].sort((a, b) => b.captain - a.captain).slice(0, 3);
  const chips = Object.entries(band.chips).filter(([name]) => name in CHIP_NAMES);

  return (
    <section className="mt-10">
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
        <div className="flex flex-wrap">
          {eo.bands.map((b) => (
            <button
              key={b.key}
              type="button"
              onClick={() => {
                setBandKey(b.key);
                setRows(ROWS);
              }}
              aria-pressed={b.key === band.key}
              className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors ${
                b.key === band.key ? "bg-lime text-ink border-lime" : "border-line-bright text-dim hover:text-chalk"
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <TeamIdField
            action="Compare my team"
            onLoad={load}
            onInvalid={() => setStatus("Enter your FPL team ID — the number in your team's URL on the FPL site.")}
          />
        </div>
        <span className="ml-auto font-mono text-xs text-faint tabular-nums">
          GW{eo.gameweek} · {band.sampled.toLocaleString("en-GB")} managers sampled
        </span>
      </div>

      {status && <p className="mt-3 border-l-2 border-lime pl-3 text-sm text-dim">{status}</p>}

      <div className="mt-8 grid gap-x-12 gap-y-4 sm:grid-cols-2 max-w-4xl">
        <Facts
          label="Most captained"
          items={topCaptains.map((p) => [byId.get(p.id)?.name ?? `#${p.id}`, `${p.captain.toFixed(0)}%`])}
        />
        <Facts
          label="Chips played"
          items={chips.length ? chips.map(([name, share]) => [CHIP_NAMES[name], `${share.toFixed(0)}%`]) : [["None", "—"]]}
        />
      </div>

      {team && split && (
        <section className="mt-12">
          <h2 className="font-display text-2xl font-black tracking-[-0.03em]">{OWNERSHIP.yourTeam}</h2>
          <p className="mt-2 max-w-2xl text-sm text-dim">
            {team.source === "plan"
              ? fill(OWNERSHIP.plannedNote, { gameweek: nextGameweek ?? "" })
              : fill(team.chip === "freehit" ? OWNERSHIP.freeHitNote : OWNERSHIP.yourTeamNote, {
                  gameweek: eo.gameweek,
                })}{" "}
            {planned && (team.source === "confirmed" || confirmed || storedId) && (
              <button
                type="button"
                onClick={() => {
                  if (team.source === "confirmed") setPreferConfirmed(false);
                  else if (confirmed) setPreferConfirmed(true);
                  else if (storedId) void load(storedId);
                }}
                className="link-rule text-chalk"
              >
                {team.source === "plan"
                  ? fill(OWNERSHIP.useConfirmed, { gameweek: eo.gameweek })
                  : OWNERSHIP.usePlanned}
              </button>
            )}
          </p>
          <div className="mt-5 grid gap-8 lg:grid-cols-2">
            <ExposureList
              title={OWNERSHIP.threats}
              blurb={OWNERSHIP.threatsBlurb}
              rows={split.threats}
              byId={byId}
              eoLabel={forward ? `GW${nextGameweek} EO` : "EO"}
            />
            <ExposureList
              title={OWNERSHIP.differentials}
              blurb={OWNERSHIP.differentialsBlurb}
              rows={split.differentials}
              byId={byId}
              eoLabel={forward ? `GW${nextGameweek} EO` : "EO"}
            />
          </div>
        </section>
      )}

      <section className="mt-14">
        <h2 className="kicker">{OWNERSHIP.table}</h2>
        {projected && (
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-faint">
            {fill(OWNERSHIP.projectedNote, { next: nextGameweek ?? "", sample: eo.gameweek })}
          </p>
        )}
        <div tabIndex={0} className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse">
            <thead>
              <tr>
                <Th align="left">Player</Th>
                <Th align="left">{projected ? `GW${nextGameweek} EO, projected` : "EO"}</Th>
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
                return (
                  <tr key={row.id} className="hover:bg-ink-raised transition-colors">
                    <th scope="row" className="py-2 pr-4 border-b border-line text-left">
                      <span className="flex items-center gap-2">
                        <Badge teamCode={player?.teamCode} team={player?.team ?? ""} size={14} />
                        <PlayerLink id={row.id} className="font-display text-sm font-semibold tracking-tight">
                          {player?.name ?? `#${row.id}`}
                        </PlayerLink>
                        <span className="font-mono text-[0.625rem] text-faint">
                          {player?.team} · {player?.position}
                        </span>
                      </span>
                    </th>
                    <td className="py-2 pr-4 border-b border-line w-[40%]">
                      <span className="flex items-center gap-3">
                        <span className="h-1.5 flex-1 bg-line">
                          <span
                            className="block h-full bg-lime"
                            style={{ width: `${Math.min((row.projected ?? row.eo) / 2, 100)}%` }}
                          />
                        </span>
                        <span className="w-12 text-right font-mono text-sm font-bold tabular-nums">
                          {(row.projected ?? row.eo).toFixed(0)}%
                        </span>
                      </span>
                    </td>
                    {projected && <Td>{row.eo.toFixed(0)}%</Td>}
                    <Td>{row.owned.toFixed(0)}%</Td>
                    <Td>{(projected ? (row.selected ?? row.starting) : row.starting).toFixed(0)}%</Td>
                    <Td>{row.captain.toFixed(0)}%</Td>
                    {team && (
                      <Td strong={you !== undefined && you > 0}>
                        {you === undefined ? "—" : you === 0 ? "Bench" : you >= 3 ? "TC" : you === 2 ? "C" : "✓"}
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
                <span className="ml-2 font-mono text-[0.625rem] text-faint">
                  {player?.team} ·{" "}
                  <span className={row.owned && row.mine === 0 ? "text-caution" : ""}>{yourRole(row)}</span> · them{" "}
                  {row.eo.toFixed(0)}% {eoLabel}
                </span>
              </span>
              <span className={`font-mono font-bold tabular-nums ${row.net < 0 ? "text-flare" : "text-lime"}`}>
                {row.net > 0 ? "+" : "−"}
                {Math.abs(row.net).toFixed(0)}
              </span>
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
    <td className={`text-right py-2 px-2 border-b border-line font-mono text-sm tabular-nums whitespace-nowrap ${strong ? "text-lime font-bold" : "text-dim"}`}>
      {children}
    </td>
  );
}
