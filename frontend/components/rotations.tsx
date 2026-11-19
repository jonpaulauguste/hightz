"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { SetPieceTags } from "@/components/set-piece-tags";
import { ROTATIONS } from "@/content/copy";
import { fdrBar, fdrStyle } from "@/lib/fdr";
import { plannedPicks } from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import {
  bestClubPairs,
  type ClubPairScore,
  type RotationGroup,
  type RotationMeasure,
  type RotationPlayer,
  suggestions,
  type WeekFixture,
} from "@/lib/rotation";

interface Club {
  short: string;
  name: string;
  code: number;
}

const WEEK_OPTIONS = [5, 10, 15];
const SHOWN = 10;
const PER_CLUB = 2;
const GROUP_ORDER: RotationGroup[] = ["keepers", "defenders", "attackers"];

/**
 * The rotation finder: pairs of clubs whose bad weeks don't overlap, and the
 * players at each worth owning to use them.
 */
export function RotationFinder({
  clubs,
  fixtures,
  players,
  gameweeks,
  next,
  measures,
}: {
  clubs: Club[];
  fixtures: Record<string, WeekFixture[]>;
  players: RotationPlayer[];
  gameweeks: number[];
  next: number | null;
  /** Which model measures the data can support yet. */
  measures: { cleanSheets: boolean; goals: boolean };
}) {
  const available = WEEK_OPTIONS.filter((w) => w <= gameweeks.length);
  const [measure, setMeasure] = useState<RotationMeasure>("fixtures");
  const [weeks, setWeeks] = useState(available[available.length - 1] ?? gameweeks.length);
  // Just under £7m: nobody benches a player that expensive.
  const [maxPrice, setMaxPrice] = useState(6.5);
  const [club, setClub] = useState<string | null>(null);

  const byShort = useMemo(() => new Map(clubs.map((c) => [c.short, c])), [clubs]);

  // Clubs you already have players at, from the planner: one click to see who
  // rotates with them.
  const stored = planStore.use();
  const yourClubs = useMemo(() => {
    if (next === null) return [];
    const teams = new Map(players.map((p) => [p.id, p.team]));
    const picks = plannedPicks(stored, next, new Set(teams.keys())) ?? [];
    return [...new Set(picks.map((p) => teams.get(p.element)).filter((t): t is string => !!t))].sort();
  }, [stored, next, players]);

  const pairs = useMemo(
    () =>
      bestClubPairs(
        clubs.map((c) => c.short),
        fixtures,
        { measure, weeks, club, limit: SHOWN },
      ),
    [clubs, fixtures, measure, weeks, club],
  );

  const measureOptions: Array<[string, string]> = [["fixtures", ROTATIONS.fixtures]];
  if (measures.cleanSheets) measureOptions.push(["cleanSheets", ROTATIONS.cleanSheets]);
  if (measures.goals) measureOptions.push(["goals", ROTATIONS.goals]);

  return (
    <section className="mt-10">
      <div className="rule flex flex-wrap items-center gap-x-8 gap-y-4 py-4">
        <Segmented options={measureOptions} value={measure} onChange={(v) => setMeasure(v as RotationMeasure)} />
        <label className="flex items-center gap-2">
          <span className="kicker">{ROTATIONS.weeks}</span>
          <Segmented
            options={available.map((w) => [String(w), String(w)])}
            value={String(weeks)}
            onChange={(v) => setWeeks(Number(v))}
          />
        </label>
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
        <label className="flex items-center gap-2">
          <span className="kicker">{ROTATIONS.with}</span>
          <select
            value={club ?? ""}
            onChange={(e) => setClub(e.target.value || null)}
            className="border border-line-bright bg-ink px-2 py-1 text-sm focus:border-lime focus:outline-none"
          >
            <option value="">{ROTATIONS.anyClub}</option>
            {clubs.map((c) => (
              <option key={c.short} value={c.short}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {yourClubs.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-faint">
          {ROTATIONS.yours}
          {yourClubs.map((short) => (
            <button
              key={short}
              type="button"
              aria-pressed={club === short}
              onClick={() => setClub(club === short ? null : short)}
              className={`rounded-full border px-2 py-0.5 ${
                club === short ? "border-lime text-chalk" : "border-line-bright text-dim hover:border-lime hover:text-chalk"
              }`}
            >
              {short}
            </button>
          ))}
        </p>
      )}

      {pairs.length === 0 ? (
        <p className="mt-10 text-dim">{ROTATIONS.empty}</p>
      ) : (
        <ol className="mt-8 space-y-6">
          {pairs.map((pair) => (
            <li key={`${pair.a}-${pair.b}`}>
              <PairCard
                pair={pair}
                clubs={[byShort.get(pair.a), byShort.get(pair.b)]}
                fixtures={fixtures}
                gameweeks={gameweeks.slice(0, weeks)}
                measure={measure}
                players={players}
                maxPrice={maxPrice}
              />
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
    <div className="flex" data-glide role="group">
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

const percent = (value: number) => `${Math.round(value * 100)}%`;

function summary(pair: ClubPairScore, measure: RotationMeasure, names: [string, string]): string[] {
  const clashes = pair.clashes === 0 ? ROTATIONS.noClashes : `${pair.clashes} ${ROTATIONS.clashes}`;
  if (measure === "cleanSheets") {
    return [
      `${percent(pair.cleanSheets)} ${ROTATIONS.cleanSheetWeek}`,
      `${percent(pair.alone.cleanSheets)} ${ROTATIONS.betterAlone}`,
      clashes,
    ];
  }
  if (measure === "goals") {
    return [
      `${pair.goals.toFixed(2)} ${ROTATIONS.goalsWeek}`,
      `${pair.alone.goals.toFixed(2)} ${ROTATIONS.betterAlone}`,
      clashes,
    ];
  }
  return [
    clashes,
    `${ROTATIONS.hardAlone} ${names[0]} ${pair.hard.a}, ${names[1]} ${pair.hard.b}`,
    `${pair.meanDifficulty.toFixed(1)} ${ROTATIONS.easier}`,
  ];
}

function PairCard({
  pair,
  clubs,
  fixtures,
  gameweeks,
  measure,
  players,
  maxPrice,
}: {
  pair: ClubPairScore;
  clubs: [Club | undefined, Club | undefined];
  fixtures: Record<string, WeekFixture[]>;
  gameweeks: number[];
  measure: RotationMeasure;
  players: RotationPlayer[];
  maxPrice: number;
}) {
  const sides = [
    { key: "a" as const, short: pair.a, club: clubs[0] },
    { key: "b" as const, short: pair.b, club: clubs[1] },
  ];
  const [first, ...rest] = summary(pair, measure, [pair.a, pair.b]);

  return (
    <article className="rounded-md border border-line bg-ink-raised p-4">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h3 className="flex flex-wrap items-center gap-x-3 gap-y-1 font-display text-lg font-bold tracking-tight">
          {sides.map((side, i) => (
            <span key={side.key} className="flex items-center gap-2">
              {i === 1 && <span className="font-mono text-xs font-normal text-faint">+</span>}
              <Badge teamCode={side.club?.code} team={side.short} size={22} />
              {side.club?.name ?? side.short}
            </span>
          ))}
        </h3>
        <p className="flex flex-wrap gap-x-4 font-mono text-xs tabular-nums text-dim">
          <span className="font-bold text-chalk">{first}</span>
          {rest.map((s) => (
            <span key={s}>{s}</span>
          ))}
          <span>
            {ROTATIONS.starts} {pair.starts.a}–{pair.starts.b}
          </span>
        </p>
      </header>

      <div tabIndex={0} className="mt-4 overflow-x-auto">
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
            {sides.map((side) => (
              <tr key={side.key}>
                <th scope="row" className="pr-2 text-left font-normal text-dim">
                  {side.short}
                </th>
                {gameweeks.map((gw, week) => {
                  const fixture = fixtures[side.short]?.[week];
                  const started = pair.picks[week] === side.key;
                  const odds =
                    measure === "cleanSheets"
                      ? percent(fixture?.cleanSheets ?? 0)
                      : measure === "goals"
                        ? (fixture?.goals ?? 0).toFixed(1)
                        : null;
                  return (
                    <td
                      key={gw}
                      title={`${started ? `${ROTATIONS.start} · ` : ""}${fixture?.label || "Blank"}`}
                      // The week this club starts is the full difficulty
                      // colour; the weeks its partner covers are muted to a
                      // bar underneath, so the start pattern reads at a
                      // glance without fading the text below legibility.
                      className={`min-w-[2.75rem] rounded-sm px-1 py-1 text-center font-bold ${
                        started
                          ? `${fixture?.difficulty == null ? "bg-fdr-3 text-chalk" : fdrStyle(fixture.difficulty)} ring-2 ring-lime ring-inset`
                          : `bg-ink-raised text-dim border-b-[3px] ${fdrBar(fixture?.difficulty ?? 3)}`
                      }`}
                    >
                      <span className="block leading-tight">{fixture?.label || "—"}</span>
                      {odds && <span className="block text-[0.5625rem] font-normal leading-tight opacity-80">{odds}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {GROUP_ORDER.map((group) => (
          <div key={group}>
            <h4 className="kicker">{ROTATIONS.groups[group]}</h4>
            <ul className="mt-1.5 space-y-1 text-sm">
              {sides.flatMap((side) => {
                const options = suggestions(players, side.short, group, { maxPrice, weeks: gameweeks.length, limit: PER_CLUB });
                if (options.length === 0) {
                  return [
                    <li key={`${side.short}-none`} className="font-mono text-[0.6875rem] text-faint">
                      {side.short}: {ROTATIONS.nobody}
                    </li>,
                  ];
                }
                return options.map((player) => (
                  <li key={player.id} className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-[0.625rem] text-faint">{side.short} </span>
                      <PlayerLink id={player.id} className="font-semibold">
                        {player.name}
                      </PlayerLink>
                      <SetPieceTags roles={player.setPieces} className="ml-1.5 align-middle" />
                    </span>
                    <span className="shrink-0 font-mono text-[0.6875rem] tabular-nums text-dim">
                      £{player.price.toFixed(1)}m ·{" "}
                      {player.xp.slice(0, gameweeks.length).reduce((sum, x) => sum + x, 0).toFixed(0)} xP
                    </span>
                  </li>
                ));
              })}
            </ul>
          </div>
        ))}
      </div>
    </article>
  );
}
