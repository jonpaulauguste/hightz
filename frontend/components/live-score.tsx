"use client";

import { useMemo } from "react";

import { LiveNote } from "@/components/live-note";
import { LivePitch, LivePitchSkeleton, type LivePlayer } from "@/components/live-pitch";
import type { EntryScore, LiveFixture } from "@/lib/live";
import type { LivePickRow } from "@/lib/live-pitch";
import { currentGameweek, useLivePoll } from "@/lib/live-poll";
import { type Packed, unpack } from "@/lib/packed";
import type { Gameweek } from "@/lib/types";
import { useTeamId } from "@/lib/use-team-id";

interface LivePayload {
  gameweek: number;
  updatedAt: string;
  chip: string | null;
  score: EntryScore;
  fixtures: LiveFixture[];
  players: LivePickRow[];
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
  if (url === null) return null;
  if (poll.data === null) {
    if (poll.error === null) return <Loading gameweek={gameweek!.id} />;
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

      <LivePitch
        rows={rows}
        chip={chip}
        byId={byId}
        subbedIn={new Set(subs.map((sub) => sub.in))}
      />

      <LiveNote />
    </section>
  );
}

/** The same shape as the loaded view, so the pitch does not move when it fills. */
function Loading({ gameweek }: { gameweek: number }) {
  return (
    <section className="mt-12">
      <div className="rule pt-4 flex flex-wrap items-baseline justify-between gap-4">
        <h3 className="kicker">Gameweek {gameweek}, live</h3>
        <p role="status" className="font-mono text-xs text-faint">
          Fetching your team sheet…
        </p>
      </div>

      <div className="mt-6 flex flex-wrap items-baseline gap-x-10 gap-y-4">
        <div aria-hidden className="figure text-[clamp(3.5rem,11vw,6rem)] text-faint">
          –
        </div>
        {/* Holds the figures' room, wording included, so they wrap the same way. */}
        <div aria-hidden className="invisible flex flex-wrap gap-x-10 gap-y-3">
          <Figure label="Bonus" value="all confirmed" />
          <Figure label="On the bench" value="0" />
          <Figure label="Still to play" value="0 of 11" />
        </div>
      </div>

      <LivePitchSkeleton />
    </section>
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
