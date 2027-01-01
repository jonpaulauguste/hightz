"use client";

import { useEffect, useState } from "react";

import { Figure } from "@/components/figure";
import { TEAM_MONEY } from "@/content/copy";
import { loadEntry } from "@/lib/entry-cache";
import { squadMoney } from "@/lib/squad-now";
import { type SquadInput, useSquadNow } from "@/lib/use-squad-now";

interface Deadline {
  value: number | null;
  bank: number | null;
}

const pounds = (value: number) => `£${value.toFixed(1)}m`;

/**
 * Squad value and bank for My team.
 *
 * FPL's own figures are from the last deadline: price changes since are not in
 * them, and after a Free Hit they are the borrowed squad's. These are worked
 * out from the squad owned now; FPL's are the fallback, and labelled.
 */
export function TeamMoney(built: SquadInput) {
  const { teamId, plan, first, byId, failed } = useSquadNow(built);
  const money = plan && first !== undefined ? squadMoney(plan, first, byId) : null;
  // Loaded, but not something that can be priced, or not loaded at all.
  const stale = failed || (plan !== null && money === null);
  const [deadline, setDeadline] = useState<Deadline | null>(null);

  useEffect(() => {
    if (!stale || teamId === null) return;
    let current = true;
    loadEntry(teamId).then((loaded) => {
      if (!current || !loaded.ok) return;
      const { entry } = loaded.body as {
        entry: { last_deadline_value: number | null; last_deadline_bank: number | null } | null;
      };
      setDeadline({
        value: entry?.last_deadline_value == null ? null : entry.last_deadline_value / 10,
        bank: entry?.last_deadline_bank == null ? null : entry.last_deadline_bank / 10,
      });
    });
    return () => {
      current = false;
    };
  }, [stale, teamId]);

  const shown = money ?? (stale ? deadline : null);
  const note = money?.planned ? TEAM_MONEY.planned : stale && deadline ? TEAM_MONEY.deadline : null;

  return (
    <>
      <Figure label={TEAM_MONEY.value} value={shown?.value ?? null} format={pounds} />
      <Figure label={TEAM_MONEY.bank} value={shown?.bank ?? null} format={pounds} />
      {note && <p className="basis-full text-xs text-faint">{note}</p>}
    </>
  );
}
