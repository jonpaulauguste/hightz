import { fill, TRANSFERS } from "@/content/copy";
import { MAX_FREE_TRANSFERS } from "@/lib/plan";
import {
  CONGESTED_DEADLINES,
  NAILED,
  type Outlook,
  RECENT,
  type RollVerdict,
} from "@/lib/transfer-outlook";
import type { Player } from "@/lib/types";

/** Whether to keep this week's free transfer, and the two numbers that decide it. */
export function RollNote({ verdict }: { verdict: RollVerdict }) {
  const { roll, cost, value, deadlines } = verdict;
  const numbers = { cost: cost.toFixed(1), value: value.toFixed(1), deadlines };
  return (
    <div role="note" className="mt-4 max-w-2xl rounded-md border border-line-bright bg-ink-raised px-4 py-3 text-sm">
      <p className="text-dim">
        <strong className="font-semibold text-chalk">{roll ? TRANSFERS.rollTitle : TRANSFERS.moveTitle}.</strong>{" "}
        {verdict.free >= MAX_FREE_TRANSFERS
          ? TRANSFERS.moveFull
          : fill(roll ? TRANSFERS.roll : TRANSFERS.move, numbers)}
      </p>
      {deadlines >= CONGESTED_DEADLINES && (
        <p className="mt-1 text-xs text-faint">{fill(TRANSFERS.congested, { nailed: NAILED, recent: RECENT })}</p>
      )}
    </div>
  );
}

/** A line under a suggested move when either player is a booking from a ban. */
export function BookingNote({ player, outlook }: { player: Player; outlook: Outlook }) {
  const ban = outlook.bans[player.id];
  if (!ban) return null;
  return (
    <div className="mt-1 text-xs text-flare">
      {fill(TRANSFERS.booking, { name: player.web_name, yellows: ban.yellows })}
    </div>
  );
}
