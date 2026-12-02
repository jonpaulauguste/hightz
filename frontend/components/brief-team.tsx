"use client";

import Link from "next/link";
import { useMemo } from "react";

import type { EntryScore, LiveFixture } from "@/lib/live";
import { currentGameweek, useLivePoll } from "@/lib/live-poll";
import type { Gameweek } from "@/lib/types";
import { useTeamId } from "@/lib/use-team-id";

interface LivePayload {
  gameweek: number;
  score: EntryScore;
  fixtures: LiveFixture[];
}

/**
 * Your team's gameweek on the home page, if a team ID is saved in this
 * browser. Otherwise one line pointing to where you connect it.
 */
export function BriefTeam({ gameweeks }: { gameweeks: Gameweek[] }) {
  const teamId = useTeamId();
  const gameweek = useMemo(() => currentGameweek(gameweeks), [gameweeks]);
  const url =
    teamId !== null && gameweek !== null
      ? `/api/entry/${encodeURIComponent(teamId)}/live/${gameweek.id}`
      : null;
  const poll = useLivePoll<LivePayload>(url, "Could not load your score.");

  if (teamId === null) {
    return (
      <p className="mt-3 text-sm text-dim">
        Add your team ID to see your gameweek here.
      </p>
    );
  }

  if (poll.data === null) {
    return (
      <p className="mt-3 font-mono text-sm text-faint">
        {poll.error ?? (gameweek === null ? "From Gameweek 1." : "Loading…")}
      </p>
    );
  }

  const { score } = poll.data;
  return (
    <div className="mt-3 flex items-baseline gap-3">
      <span className="figure text-4xl">{score.gross}</span>
      <span className="font-mono text-xs text-faint">
        GW{poll.data.gameweek}
        {poll.live && <span className="ml-2 text-lime">Live</span>}
        {score.provisionalBonus > 0 && <span className="ml-2">~{score.provisionalBonus} bonus</span>}
        {score.transferCost > 0 && <span className="ml-2 text-flare">−{score.transferCost} hit</span>}
      </span>
    </div>
  );
}

export function BriefTeamLink() {
  const teamId = useTeamId();
  return (
    <Link href="/team" className="kicker hover:text-lime transition-colors">
      {teamId === null ? "Connect my team" : "My team"} <span aria-hidden>→</span>
    </Link>
  );
}
