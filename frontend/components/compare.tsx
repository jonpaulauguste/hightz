"use client";

import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { PlayerRadar } from "@/components/player-radar";
import { clubColours } from "@/lib/club-colours";
import type { Player, Position } from "@/lib/types";
import { type Packed, unpack } from "@/lib/packed";

const POSITIONS: Position[] = ["GKP", "DEF", "MID", "FWD"];
const MAX_PLAYERS = 3;

/**
 * Pick two or three players and compare them on a radar.
 *
 * Restricted to one position at a time, deliberately. Comparing a goalkeeper
 * to a striker on the same axes produces a chart that looks meaningful and
 * says nothing — they score points through entirely different actions, and the
 * percentiles would be against different populations. Choosing a position
 * first makes the comparison honest.
 */
export function Compare({ players: packed }: { players: Packed<Player> }) {
  const players = useMemo(() => unpack(packed), [packed]);
  const [position, setPosition] = useState<Position>("MID");
  const [selected, setSelected] = useState<number[]>([]);
  const [query, setQuery] = useState("");

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const candidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return players
      .filter((p) => p.position === position)
      .filter(
        (p) =>
          !needle ||
          p.web_name.toLowerCase().includes(needle) ||
          p.full_name.toLowerCase().includes(needle) ||
          p.team.toLowerCase().includes(needle),
      )
      .sort((a, b) => b.total_points - a.total_points)
      .slice(0, 60);
  }, [players, position, query]);

  const chosen = selected
    .map((id) => byId.get(id))
    .filter((p): p is Player => p !== undefined);

  function toggle(id: number) {
    setSelected((current) => {
      if (current.includes(id)) return current.filter((x) => x !== id);
      if (current.length >= MAX_PLAYERS) return current;
      return [...current, id];
    });
  }

  function changePosition(next: Position) {
    setPosition(next);
    // Selections do not survive a position change: the radar axes and the
    // percentile population are both position-specific, so keeping them would
    // silently compare players against the wrong peers.
    setSelected([]);
  }

  return (
    <div className="grid lg:grid-cols-[minmax(0,20rem)_1fr] gap-8 lg:gap-12">
      <div>
        <div className="rule pt-4 flex items-center gap-3">
          <span className="kicker">Position</span>
          <div className="flex" data-glide>
            {POSITIONS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => changePosition(p)}
                aria-pressed={position === p}
                className={`font-mono text-xs font-medium px-2.5 py-1 border -ml-px first:ml-0 transition-colors ${
                  position === p
                    ? "bg-lime text-ink border-lime"
                    : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name or club"
          aria-label="Search players to compare"
          className="mt-4 w-full bg-ink-raised border border-line-bright px-3 py-2 text-sm placeholder:text-faint focus:border-lime focus:outline-none"
        />

        <p className="mt-3 font-mono text-xs text-faint">
          {selected.length}/{MAX_PLAYERS} selected
          {selected.length >= MAX_PLAYERS && " — deselect one to swap"}
        </p>

        <ul className="mt-2 max-h-[32rem] overflow-y-auto border border-line">
          {candidates.map((player) => {
            const isSelected = selected.includes(player.id);
            const full = !isSelected && selected.length >= MAX_PLAYERS;
            const { primary } = clubColours(player.team);

            return (
              <li key={player.id}>
                <button
                  type="button"
                  onClick={() => toggle(player.id)}
                  disabled={full}
                  aria-pressed={isSelected}
                  className={`w-full flex items-center gap-3 px-3 py-2 border-b border-line text-left transition-colors ${
                    isSelected ? "bg-ink-raised" : "enabled:hover:bg-ink-raised"
                  } disabled:opacity-35 disabled:cursor-not-allowed`}
                >
                  <span
                    aria-hidden
                    className="w-1 self-stretch shrink-0"
                    style={{ backgroundColor: isSelected ? primary : "transparent" }}
                  />
                  <PlayerPhoto playerCode={player.code} name={player.web_name} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-display font-semibold text-sm tracking-tight truncate">
                      {player.web_name}
                    </span>
                    <span className="flex items-center gap-1.5 font-mono text-[0.625rem] text-faint">
                      <Badge teamCode={player.team_code} team={player.team} size={11} />
                      {player.team} · £{player.price.toFixed(1)}
                    </span>
                  </span>
                  <span className="font-mono text-sm tabular-nums text-dim shrink-0">
                    {player.total_points}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        {chosen.length < 2 ? (
          <div className="border border-line-bright p-8 sm:p-12">
            <div className="figure text-[clamp(1.75rem,5vw,3rem)] text-line-bright">
              PICK TWO
            </div>
            <p className="mt-6 text-dim leading-relaxed max-w-xl">
              Choose at least two {position} players from the list. The radar plots each of
              them against everyone else in that position, so the shape tells you what kind
              of player they are, not just how many points they scored.
            </p>
            <p className="mt-4 text-sm text-faint leading-relaxed max-w-xl">
              Colours come from their clubs — compare an Arsenal player to a Chelsea one and
              you get red against blue without needing to read a legend.
            </p>
          </div>
        ) : (
          <PlayerRadar players={chosen} allPlayers={players} position={position} />
        )}
      </div>
    </div>
  );
}
