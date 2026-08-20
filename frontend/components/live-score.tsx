"use client";

import { useEffect, useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import type { EntryScore, FixtureState, LiveFixture } from "@/lib/live";
import type { Gameweek, Player } from "@/lib/types";
import { useTeamId } from "@/lib/use-team-id";

interface LivePlayerRow {
  element: number;
  position: number;
  multiplier: number;
  isCaptain: boolean;
  isViceCaptain: boolean;
  minutes: number;
  points: number;
  provisionalBonus: number;
  state: FixtureState;
}

interface LivePayload {
  gameweek: number;
  updatedAt: string;
  chip: string | null;
  score: EntryScore;
  fixtures: LiveFixture[];
  players: LivePlayerRow[];
}

type Result = { status: "ok"; data: LivePayload } | { status: "error"; message: string };

const REFRESH_MS = 60_000;

const CHIP_NAMES: Record<string, string> = {
  "3xc": "Triple Captain",
  bboost: "Bench Boost",
  freehit: "Free Hit",
  wildcard: "Wildcard",
  manager: "Assistant Manager",
};

/** The gameweek in progress, from deadlines rather than a possibly stale flag. */
function currentGameweek(gameweeks: Gameweek[]): Gameweek | null {
  const now = Date.now();
  const passed = gameweeks.filter((gw) => Date.parse(gw.deadline_time) <= now);
  return passed.length > 0 ? passed[passed.length - 1] : null;
}

/**
 * Your gameweek, updating while the matches are on.
 *
 * Shows provisional bonus — the points the game will award at full time but
 * has not yet — because during a match those are the difference between
 * thinking you are winning and actually winning.
 */
export function LiveScore({ players, gameweeks }: { players: Player[]; gameweeks: Gameweek[] }) {
  const teamId = useTeamId();
  const [result, setResult] = useState<Result | null>(null);
  const [tick, setTick] = useState(0);

  const gameweek = useMemo(() => currentGameweek(gameweeks), [gameweeks]);
  const byId = useMemo(() => new Map(players.map((player) => [player.id, player])), [players]);

  useEffect(() => {
    if (teamId === null || gameweek === null) return;
    const controller = new AbortController();

    fetch(`/api/entry/${encodeURIComponent(teamId)}/live/${gameweek.id}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setResult({ status: "error", message: body.error ?? "Could not load your score." });
          return;
        }
        setResult({ status: "ok", data: body as LivePayload });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setResult({ status: "error", message: "Could not reach the server." });
      });

    return () => controller.abort();
  }, [teamId, gameweek, tick]);

  const anyLive =
    result?.status === "ok" && result.data.fixtures.some((f) => f.started && !f.finished);

  useEffect(() => {
    if (!anyLive) return;
    const timer = setInterval(() => setTick((n) => n + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [anyLive]);

  // Before the first deadline, or before this gameweek's picks exist, there is
  // simply nothing to show. Say nothing rather than showing an empty shell.
  if (teamId === null || gameweek === null || result === null || result.status === "error") {
    return null;
  }

  const { score, players: rows, chip } = result.data;
  const starters = rows.filter((row) => row.multiplier > 0);
  const bench = rows.filter((row) => row.multiplier === 0);

  return (
    <section className="mt-12">
      <div className="rule pt-4 flex flex-wrap items-baseline justify-between gap-4">
        <h3 className="kicker">Gameweek {result.data.gameweek}, live</h3>
        <div className="flex items-center gap-4 font-mono text-xs text-faint">
          {chip && <span className="text-lime">{CHIP_NAMES[chip] ?? chip}</span>}
          {anyLive && (
            <span className="flex items-center gap-1.5 text-lime">
              <span className="h-1.5 w-1.5 bg-lime animate-pulse" aria-hidden />
              Live
            </span>
          )}
          <button
            type="button"
            onClick={() => setTick((n) => n + 1)}
            className="link-rule hover:text-chalk"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-baseline gap-x-10 gap-y-4">
        <div className="figure text-[clamp(3.5rem,11vw,6rem)]">{score.points}</div>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <Figure
            label="Bonus"
            value={
              score.provisionalBonus > 0 ? `${score.provisionalBonus} provisional` : "all confirmed"
            }
          />
          <Figure label="On the bench" value={String(score.benchPoints)} />
          {score.transferCost > 0 && <Figure label="Hit" value={`−${score.transferCost}`} />}
          <Figure
            label="Still to play"
            value={`${score.toPlay} of ${score.played + score.live + score.toPlay}`}
          />
        </div>
      </div>

      <div className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <PickList title="Starting eleven" rows={starters} byId={byId} />
        <PickList title="Bench" rows={bench} byId={byId} />
      </div>

      <p className="mt-6 text-xs text-faint max-w-2xl leading-relaxed">
        Bonus is estimated from the BPS standings while a match is on, so it appears here
        before the game awards it. Auto-substitutions are not applied until the gameweek
        finalises — the bench is shown separately until then.
      </p>
    </section>
  );
}

function PickList({
  title,
  rows,
  byId,
}: {
  title: string;
  rows: LivePlayerRow[];
  byId: Map<number, Player>;
}) {
  if (rows.length === 0) return null;

  return (
    <div>
      <h4 className="kicker border-b border-line-bright pb-2">{title}</h4>
      <ul>
        {rows.map((row) => (
          <PickRow key={row.element} row={row} player={byId.get(row.element)} />
        ))}
      </ul>
    </div>
  );
}

const STATE_TONE: Record<FixtureState, string> = {
  finished: "bg-faint",
  live: "bg-lime",
  upcoming: "bg-line-bright",
};

const STATE_LABEL: Record<FixtureState, string> = {
  finished: "match finished",
  live: "playing now",
  upcoming: "still to play",
};

function PickRow({ row, player }: { row: LivePlayerRow; player: Player | undefined }) {
  const scored = row.points * row.multiplier;

  return (
    <li className="flex items-center gap-3 py-2 border-b border-line last:border-0">
      <span
        className={`h-2 w-2 shrink-0 ${STATE_TONE[row.state]}`}
        title={STATE_LABEL[row.state]}
        aria-hidden
      />

      <PlayerPhoto playerCode={player?.code ?? null} name={player?.web_name ?? "?"} size={24} />

      <span className="min-w-0 flex-1">
        <span className="block font-display font-semibold text-sm tracking-tight truncate">
          {player?.web_name ?? `Player ${row.element}`}
          {row.isCaptain && <span className="ml-1.5 font-mono text-[0.625rem] text-lime">C</span>}
          {row.isViceCaptain && <span className="ml-1.5 font-mono text-[0.625rem] text-faint">V</span>}
        </span>
        <span className="flex items-center gap-1 font-mono text-[0.625rem] text-faint">
          {player && <Badge teamCode={player.team_code} team={player.team} size={11} />}
          {player?.team ?? "—"} · {row.minutes}&apos;
          <span className="sr-only">{STATE_LABEL[row.state]}</span>
        </span>
      </span>

      <span className="font-mono tabular-nums text-sm">
        {scored}
        {row.provisionalBonus > 0 && (
          <span
            className="ml-1 text-[0.625rem] text-lime"
            title={`${row.provisionalBonus * row.multiplier} of these are provisional bonus`}
          >
            ~{row.provisionalBonus * row.multiplier}
          </span>
        )}
      </span>
    </li>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className="mt-1 font-mono text-lg tabular-nums">{value}</div>
    </div>
  );
}
