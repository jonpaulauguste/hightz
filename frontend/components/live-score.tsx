"use client";

import { useMemo } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { LiveNote } from "@/components/live-note";
import type { EntryScore, FixtureState, LiveFixture } from "@/lib/live";
import { currentGameweek, useLivePoll } from "@/lib/live-poll";
import { type Packed, unpack } from "@/lib/packed";
import type { Gameweek, Player } from "@/lib/types";

/** All this view needs of a player: who, and which photo and badge. */
export type LivePlayer = Pick<Player, "id" | "code" | "web_name" | "team" | "team_code">;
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


const CHIP_NAMES: Record<string, string> = {
  "3xc": "Triple Captain",
  bboost: "Bench Boost",
  freehit: "Free Hit",
  wildcard: "Wildcard",
  manager: "Assistant Manager",
};

/**
 * Your gameweek, updating while the matches are on.
 *
 * Shows provisional bonus — the points the game will award at full time but
 * has not yet — because during a match those are the difference between
 * thinking you are winning and actually winning.
 */
export function LiveScore({ players: packed, gameweeks }: { players: Packed<LivePlayer>; gameweeks: Gameweek[] }) {
  const players = useMemo(() => unpack(packed), [packed]);
  const teamId = useTeamId();
  const gameweek = useMemo(() => currentGameweek(gameweeks), [gameweeks]);
  const byId = useMemo(() => new Map(players.map((player) => [player.id, player])), [players]);

  const url =
    teamId !== null && gameweek !== null
      ? `/api/entry/${encodeURIComponent(teamId)}/live/${gameweek.id}`
      : null;
  const poll = useLivePoll<LivePayload>(url, "Could not load your score.");

  // Before the first deadline, or before this gameweek's picks exist, there is
  // simply nothing to show. Say nothing rather than showing an empty shell.
  if (url === null || poll.data === null) {
    if (poll.error === null) return null;
    return (
      <section className="mt-12 rule pt-4">
        <p className="text-sm text-dim">
          {poll.error}{" "}
          <button type="button" onClick={poll.refresh} className="link-rule hover:text-chalk">
            Try again
          </button>
        </p>
      </section>
    );
  }

  const result = { data: poll.data };
  const anyLive = poll.live;
  const { score, players: rows, chip } = result.data;
  // With Bench Boost everyone scores, so the bench is where the manager put
  // it; otherwise it is whoever will not count, after any auto-subs.
  const starters = rows.filter((row) => (chip === "bboost" ? row.position <= 11 : row.multiplier > 0));
  const bench = rows.filter((row) => !starters.includes(row));
  const subs = score.autoSubs ?? [];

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
          {poll.error && <span className="text-caution">Retrying…</span>}
          <button type="button" onClick={poll.refresh} className="link-rule hover:text-chalk">
            Refresh
          </button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-baseline gap-x-10 gap-y-4">
        <div className="figure text-[clamp(3.5rem,11vw,6rem)]">{score.gross}</div>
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

      {subs.length > 0 && (
        <p className="mt-6 text-sm text-dim">
          <span className="text-chalk font-semibold">Provisional auto-subs:</span>{" "}
          {subs
            .map((sub) => `${byId.get(sub.in)?.web_name ?? `#${sub.in}`} for ${byId.get(sub.out)?.web_name ?? `#${sub.out}`}`)
            .join(", ")}
          . Their matches are over, so FPL will make these when the gameweek is final.
        </p>
      )}

      <div className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <PickList title="Starting eleven" rows={starters} byId={byId} />
        <PickList title="Bench" rows={bench} byId={byId} />
      </div>

      <LiveNote />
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
  byId: Map<number, LivePlayer>;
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

function PickRow({ row, player }: { row: LivePlayerRow; player: LivePlayer | undefined }) {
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
