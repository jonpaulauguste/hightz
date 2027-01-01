"use client";

import { useEffect, useState } from "react";

import { PlayerLink } from "@/components/player-link";
import { PointsBreakdown } from "@/components/points-breakdown";
import { CARD_SIZE, SquadCard } from "@/components/squad-card";
import { autoSubs, livePoints, playerStat, type LiveSnapshot, type Pick } from "@/lib/live";
import type { SetPiece } from "@/lib/set-pieces";
import type { Position } from "@/lib/types";

/** The few fields a pitch needs, so the page ships a small roster, not every player. */
export interface RosterPlayer {
  web_name: string;
  code: number;
  team: string;
  position: Position;
  setPieces: SetPiece[];
}

interface PicksPayload {
  picks: Pick[];
  active_chip: string | null;
  automatic_subs?: Array<{ element_in: number; element_out: number }>;
  entry_history?: { event_transfers_cost?: number };
}

type Loaded = { picks: PicksPayload; live: LiveSnapshot };

const ROWS: Position[] = ["GKP", "DEF", "MID", "FWD"];

const CHIPS: Record<string, string> = {
  "3xc": "Triple Captain",
  bboost: "Bench Boost",
  freehit: "Free Hit",
  wildcard: "Wildcard",
  manager: "Assistant Manager",
};

/**
 * One manager's gameweek on a pitch: who scored what, and how.
 *
 * Fetched when opened rather than with the league table, so a table of fifty
 * managers costs nothing until someone asks about one of them. The live
 * snapshot is cached at the edge, so opening a second team reuses it.
 */
export function TeamBreakdown({
  entry,
  gameweek,
  roster,
}: {
  entry: number;
  gameweek: number;
  roster: Record<number, RosterPlayer>;
}) {
  const [state, setState] = useState<Loaded | { error: string } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const get = (url: string) =>
      fetch(url, { signal: controller.signal }).then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Could not load this team.");
        return body;
      });

    Promise.all([get(`/api/picks/${entry}/${gameweek}`), get(`/api/live/${gameweek}`)])
      .then(([picks, live]) => setState({ picks, live }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ error: error instanceof Error ? error.message : "Could not load this team." });
      });

    return () => controller.abort();
  }, [entry, gameweek]);

  if (state === null) return <p className="py-6 font-mono text-xs text-faint">Fetching the team sheet…</p>;
  if ("error" in state) return <p className="py-6 text-sm text-flare">{state.error}</p>;

  const { picks: sheet, live } = state;
  // Once a gameweek is final FPL's picks already show its substitutions;
  // until then, make the ones that are certain.
  const provisional = autoSubs(sheet.picks, live, sheet.active_chip);
  const picks = { ...sheet, picks: provisional.picks };
  // With Bench Boost everyone scores, so the bench is where the manager put it.
  const starters = picks.picks.filter((p) => (sheet.active_chip === "bboost" ? p.position <= 11 : p.multiplier > 0));
  const bench = picks.picks.filter((p) => !starters.includes(p));
  const subbedIn = new Set([
    ...(sheet.automatic_subs ?? []).map((s) => s.element_in),
    ...provisional.subs.map((s) => s.in),
  ]);
  const chip = picks.active_chip ? CHIPS[picks.active_chip] ?? picks.active_chip : null;
  const focus = selected === null ? null : picks.picks.find((p) => p.element === selected) ?? null;

  const card = (pick: Pick) => {
    const player = roster[pick.element];
    const stat = playerStat(live, pick.element);
    const points = livePoints(stat);
    const counted = pick.multiplier === 0 ? points : points * pick.multiplier;
    const marker = pick.is_captain
      ? pick.multiplier === 3
        ? "3"
        : "C"
      : pick.is_vice_captain
        ? "V"
        : undefined;

    return (
      <button
        key={pick.element}
        type="button"
        onClick={() => setSelected(selected === pick.element ? null : pick.element)}
        aria-pressed={selected === pick.element}
        className={`${CARD_SIZE} rounded-md transition-shadow ${
          selected === pick.element ? "ring-2 ring-lime" : "hover:ring-2 hover:ring-white/60"
        }`}
      >
        <SquadCard
          name={player?.web_name ?? `#${pick.element}`}
          photoCode={player?.code ?? 0}
          team={player?.team ?? ""}
          marker={marker}
          corner={subbedIn.has(pick.element) ? "SUB" : undefined}
          setPieces={player?.setPieces}
          footer={
            <span className="flex items-center justify-between gap-1">
              <span className="text-ink/70">{stat.minutes}&apos;</span>
              <span className="text-2xs font-bold">
                {counted}
                {stat.provisionalBonus > 0 && <span className="text-ink/50">*</span>}
              </span>
            </span>
          }
        />
      </button>
    );
  };

  return (
    <div className="py-4">
      {provisional.subs.length > 0 && (
        <p className="mb-3 font-mono text-xs text-dim">
          Provisional auto-subs:{" "}
          {provisional.subs
            .map((sub) => `${roster[sub.in]?.web_name ?? `#${sub.in}`} for ${roster[sub.out]?.web_name ?? `#${sub.out}`}`)
            .join(", ")}
          .
        </p>
      )}

      {(chip || (picks.entry_history?.event_transfers_cost ?? 0) > 0) && (
        <p className="mb-3 font-mono text-xs text-dim">
          {chip && <span className="text-lime">{chip} played. </span>}
          {(picks.entry_history?.event_transfers_cost ?? 0) > 0 &&
            `Took a −${picks.entry_history?.event_transfers_cost} hit.`}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div>
          <div className="pitch rounded-md px-2 py-5 sm:py-7">
            <span aria-hidden className="pitch-box top-0 h-[14%] w-[44%]" />
            <span aria-hidden className="pitch-box top-0 h-[6%] w-[20%]" />
            <div className="relative flex flex-col gap-3 sm:gap-5">
              {ROWS.map((position) => (
                <div key={position} className="flex justify-center gap-1.5 sm:gap-3">
                  {starters.filter((p) => roster[p.element]?.position === position).map(card)}
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-b-md border border-t-0 border-line bg-ink-raised px-2 pt-2 pb-3">
            <div className="kicker mb-2 text-center">Bench</div>
            <div className="flex justify-center gap-1.5 sm:gap-3">{bench.map(card)}</div>
          </div>
        </div>

        <aside aria-live="polite">
          {focus ? (
            <Breakdown pick={focus} live={live} player={roster[focus.element]} />
          ) : (
            <p className="text-sm text-dim">Tap a player to see where his points came from.</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function Breakdown({ pick, live, player }: { pick: Pick; live: LiveSnapshot; player?: RosterPlayer }) {
  const stat = playerStat(live, pick.element);

  return (
    <div>
      <h3 className="font-display text-xl font-black tracking-[-0.02em]">
        <PlayerLink id={pick.element}>{player?.web_name ?? `#${pick.element}`}</PlayerLink>
      </h3>
      <PointsBreakdown
        lines={stat.breakdown ?? []}
        bps={stat.bps}
        provisionalBonus={stat.provisionalBonus}
        points={livePoints(stat)}
        multiplier={pick.multiplier}
      />
    </div>
  );
}
