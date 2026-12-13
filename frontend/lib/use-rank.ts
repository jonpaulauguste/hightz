"use client";

import { useEffect, useState } from "react";

import { loadEntry } from "@/lib/entry-cache";
import type { EntryResponse } from "@/lib/import-team";
import { planStore } from "@/lib/plan-store";
import { useTeamId } from "@/lib/use-team-id";

/**
 * Your overall rank, if the site knows your team: the connected team's live
 * rank, or the rank your planner team was loaded at. Null otherwise.
 */
export function useRank(): number | null {
  const teamId = useTeamId();
  const stored = planStore.use();
  const [live, setLive] = useState<{ teamId: string; rank: number } | null>(null);

  useEffect(() => {
    if (teamId === null) return;
    let current = true;
    loadEntry(teamId).then((result) => {
      if (!current || !result.ok) return;
      const rank = Number((result.body as EntryResponse).entry?.summary_overall_rank);
      if (Number.isInteger(rank) && rank > 0) setLive({ teamId, rank });
    });
    return () => {
      current = false;
    };
  }, [teamId]);

  if (live && live.teamId === teamId) return live.rank;
  const planned = Number((stored as { rank?: unknown } | null)?.rank);
  return Number.isInteger(planned) && planned > 0 ? planned : null;
}
