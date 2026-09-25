"use client";

import { useMemo, useState } from "react";

import { PlayerPhoto } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { ROTATIONS } from "@/content/copy";
import { fdrStyle } from "@/lib/fdr";
import { plannedPicks } from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import { bestPairs, type PairScore, type RotationMode, type RotationPlayer, type WeekFixture } from "@/lib/rotation";
import type { Position } from "@/lib/types";

const POSITIONS: Position[] = ["GKP", "DEF", "MID", "FWD"];
const WEEK_OPTIONS = [5, 10, 15];
const SHOWN = 12;

/**
 * The rotation finder: filters, a partner search, and the best pairs.
 *
 * Scoring runs here, on every change. A few hundred eligible players make
 * tens of thousands of pairs; scoring each over fifteen weeks is a few
 * milliseconds, so there is no need for anything cleverer.
 */
export function RotationFinder({
  players,
  fixtures,
  gameweeks,
  next,
}: {
  players: RotationPlayer[];
  fixtures: Record<string, WeekFixture[]>;
  gameweeks: number[];
  next: number | null;
}) {
  const available = WEEK_OPTIONS.filter((w) => w <= gameweeks.length);
  const [mode, setMode] = useState<RotationMode>("points");
  const [weeks, setWeeks] = useState(available[available.length - 1] ?? gameweeks.length);
  const [positions, setPositions] = useState<Position[]>(POSITIONS);
  // Just under £7m: nobody benches a player that expensive.
  const [maxPrice, setMaxPrice] = useState(6.5);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [search, setSearch] = useState("");

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const label = (p: RotationPlayer) => `${p.name} (${p.team})`;
  const byLabel = useMemo(() => new Map(players.map((p) => [label(p), p.id])), [players]);

  // Your planner squad, for one-click partner searches.
  const stored = planStore.use();
  const yours = useMemo(() => {
    if (next === null) return [];
    const picks = plannedPicks(stored, next, new Set(byId.keys()));
    return (picks ?? []).map((p) => byId.get(p.element)).filter((p): p is RotationPlayer => !!p);
  }, [stored, next, byId]);

  const pairs = useMemo(
    () =>
      bestPairs(players, fixtures, {
        mode,
        weeks,
        maxPrice,
        positions: anchor !== null ? POSITIONS : positions,
        anchor,
        limit: SHOWN,
      }),
    [players, fixtures, mode, weeks, maxPrice, positions, anchor],
  );

  const anchored = anchor !== null ? byId.get(anchor) : undefined;
  const toggle = (position: Position) =>
    setPositions((current) =>
      current.includes(position) ? current.filter((p) => p !== position) : [...current, position],
    );

  return (
    <section className="mt-10">
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-4 py-4">
        <Segmented
          options={[
            ["points", ROTATIONS.points],
            ["fixtures", ROTATIONS.fixtures],
          ]}
          value={mode}
          onChange={(v) => setMode(v as RotationMode)}
        />
        <label className="flex items-center gap-2">
          <span className="kicker">{ROTATIONS.weeks}</span>
          <Segmented
            options={available.map((w) => [String(w), String(w)])}
            value={String(weeks)}
            onChange={(v) => setWeeks(Number(v))}
          />
        </label>
        {anchor === null && (
          <div className="flex" role="group" aria-label="Positions">
            {POSITIONS.map((position) => (
              <button
                key={position}
                type="button"
                aria-pressed={positions.includes(position)}
                onClick={() => toggle(position)}
                className={`-ml-px border px-2.5 py-1 font-mono text-xs transition-colors first:ml-0 ${
                  positions.includes(position)
                    ? "border-lime bg-lime text-ink"
                    : "border-line-bright text-dim hover:text-chalk"
                }`}
              >
                {position}
              </button>
            ))}
          </div>
        )}
        <label className="flex items-center gap-3">
          <span className="kicker">{ROTATIONS.maxPrice}</span>
          <input
            type="range"
            min={4}
            max={8}
            step={0.5}
            value={maxPrice}
            onChange={(e) => setMaxPrice(Number(e.target.value))}
            className="w-28 accent-lime"
          />
          <span className="w-12 font-mono text-sm tabular-nums">£{maxPrice.toFixed(1)}m</span>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="kicker">{ROTATIONS.partner}</span>
        {anchored ? (
          <button
            type="button"
            onClick={() => {
              setAnchor(null);
              setSearch("");
            }}
            className="flex items-center gap-2 rounded-full border border-lime px-3 py-1 text-sm"
          >
            {anchored.name} <span className="text-faint">· {ROTATIONS.clear}</span>
          </button>
        ) : (
          <>
            <input
              list="rotation-players"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                const id = byLabel.get(e.target.value);
                if (id !== undefined) setAnchor(id);
              }}
              placeholder={ROTATIONS.partnerPlaceholder}
              aria-label={ROTATIONS.partner}
              className="w-64 border border-line-bright bg-ink px-2.5 py-1 text-sm placeholder:text-faint focus:border-lime focus:outline-none"
            />
            <datalist id="rotation-players">
              {players.map((p) => (
                <option key={p.id} value={label(p)} />
              ))}
            </datalist>
          </>
        )}
        {!anchored && yours.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-faint">
            {ROTATIONS.yours}
            {yours
              .filter((p) => p.price <= 7)
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setAnchor(p.id)}
                  className="rounded-full border border-line-bright px-2 py-0.5 text-dim hover:border-lime hover:text-chalk"
                >
                  {p.name}
                </button>
              ))}
          </span>
        )}
      </div>

      {pairs.length === 0 ? (
        <p className="mt-10 text-dim">{ROTATIONS.empty}</p>
      ) : (
        <ol className="mt-8 space-y-6">
          {pairs.map((pair) => (
            <li key={`${pair.a.id}-${pair.b.id}`}>
              <PairCard pair={pair} fixtures={fixtures} gameweeks={gameweeks.slice(0, weeks)} mode={mode} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Segmented({
  options,
  value,
  onChange,
}: {
  options: Array<[string, string]>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex" role="group">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
          className={`-ml-px border px-2.5 py-1 font-mono text-xs transition-colors first:ml-0 ${
            key === value ? "border-lime bg-lime text-ink" : "border-line-bright text-dim hover:text-chalk"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function PairCard({
  pair,
  fixtures,
  gameweeks,
  mode,
}: {
  pair: PairScore;
  fixtures: Record<string, WeekFixture[]>;
  gameweeks: number[];
  mode: RotationMode;
}) {
  const summary =
    mode === "points"
      ? [
          `${pair.points.toFixed(1)} pts`,
          `+${pair.gain.toFixed(1)} ${ROTATIONS.gain}`,
          pair.clashes ? `${pair.clashes} ${ROTATIONS.clashes}` : ROTATIONS.noClashes,
        ]
      : [
          pair.clashes ? `${pair.clashes} ${ROTATIONS.clashes}` : ROTATIONS.noClashes,
          `${pair.meanBest.toFixed(1)} ${ROTATIONS.easier}`,
          `${pair.points.toFixed(1)} pts`,
        ];

  return (
    <article className="rounded-md border border-line bg-ink-raised p-4">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Who player={pair.a} />
          <span className="font-mono text-xs text-faint">+</span>
          <Who player={pair.b} />
        </div>
        <div className="flex flex-wrap gap-x-4 font-mono text-xs tabular-nums text-dim">
          {summary.map((s, i) => (
            <span key={s} className={i === 0 ? "font-bold text-chalk" : undefined}>
              {s}
            </span>
          ))}
          <span>
            {ROTATIONS.starts} {pair.starts.a}–{pair.starts.b}
          </span>
          <span>£{pair.cost.toFixed(1)}m</span>
        </div>
      </header>

      <div className="mt-4 overflow-x-auto">
        <table className="border-separate border-spacing-[2px] font-mono text-[0.625rem] tabular-nums">
          <thead>
            <tr>
              <th />
              {gameweeks.map((gw) => (
                <th key={gw} scope="col" className="px-1 text-center font-normal text-faint">
                  {gw}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["a", "b"] as const).map((side) => {
              const player = pair[side];
              return (
                <tr key={side}>
                  <th scope="row" className="pr-2 text-left font-normal text-dim">
                    {player.name}
                  </th>
                  {gameweeks.map((gw, week) => {
                    const fixture = fixtures[player.team]?.[week];
                    const started = pair.picks[week] === side;
                    return (
                      <td
                        key={gw}
                        title={`${started ? `${ROTATIONS.start} · ` : ""}${fixture?.label || "Blank"} · ${(player.xp[week] ?? 0).toFixed(1)} xP`}
                        className={`min-w-[2.75rem] rounded-sm px-1 py-1 text-center font-bold ${
                          fixture?.difficulty == null ? "bg-fdr-3 text-chalk/50" : fdrStyle(fixture.difficulty)
                        } ${started ? "ring-2 ring-lime ring-inset" : "opacity-35"}`}
                      >
                        <span className="block leading-tight">{fixture?.label || "—"}</span>
                        {mode === "points" && (
                          <span className="block text-[0.5625rem] font-normal leading-tight opacity-80">
                            {(player.xp[week] ?? 0).toFixed(1)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function Who({ player }: { player: RotationPlayer }) {
  return (
    <span className="flex items-center gap-2">
      <PlayerPhoto playerCode={player.code} name={player.name} size={32} />
      <span>
        <PlayerLink id={player.id} className="font-display font-semibold tracking-tight">
          {player.name}
        </PlayerLink>
        <span className="block font-mono text-[0.625rem] text-faint">
          {player.position} · {player.team} · £{player.price.toFixed(1)}m
          {player.setPieces.length > 0 && <span className="text-lime"> · {player.setPieces.join(", ")}</span>}
        </span>
      </span>
    </span>
  );
}
