"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { DIFFERENTIALS, fill } from "@/content/copy";
import {
  bandForRank,
  bandName,
  benchmarkBand,
  differentialRow,
  differentials,
  type EoBandSummary,
} from "@/lib/eo";
import { type Packed, unpack } from "@/lib/packed";
import { normalisePlan, plannedPicks, sellPrice } from "@/lib/plan";
import { planStore } from "@/lib/plan-store";
import { plannedMoney } from "@/lib/squad-now";
import type { Player, Position } from "@/lib/types";
import { useRank } from "@/lib/use-rank";

const WEEKS = [1, 3, 5];
const POSITIONS: Array<Position | "ALL"> = ["ALL", "GKP", "DEF", "MID", "FWD"];

export type DifferentialPlayer = Pick<
  Player,
  | "id"
  | "web_name"
  | "team"
  | "team_code"
  | "position"
  | "price"
  | "proj"
  | "status"
  | "chance_of_playing_next_round"
>;

/**
 * Differentials: good players the managers you are chasing mostly do not
 * own. Measured against the band above your rank, because a player everyone
 * around you owns cannot lift you past them, and one the band above already
 * owns is one you need just to keep pace.
 */
export function Differentials({
  players: packed,
  bands,
  gameweek,
}: {
  players: Packed<DifferentialPlayer>;
  bands: EoBandSummary[];
  /** The first gameweek the projections cover. */
  gameweek: number | null;
}) {
  const players = useMemo(() => unpack(packed) as Player[], [packed]);
  const rank = useRank();
  const [chosen, setChosen] = useState<string | null>(null);
  const [weeks, setWeeks] = useState(1);
  const [threshold, setThreshold] = useState(20);
  const [selling, setSelling] = useState<number | null>(null);
  const [affordable, setAffordable] = useState(true);
  const [sort, setSort] = useState<"gain" | "xp">("gain");
  const [position, setPosition] = useState<Position | "ALL">("ALL");

  const auto = benchmarkBand(rank, bands);
  const benchmark =
    bands.find((band) => band.key === chosen) ?? auto ?? bands[0];
  // Your own band: from your rank, or else the one just below the benchmark.
  const benchIndex = bands.indexOf(benchmark);
  const mine = rank
    ? bandForRank(rank, bands)
    : bands[Math.min(benchIndex + 1, bands.length - 1)];

  const stored = planStore.use();
  const owned = useMemo(() => {
    if (gameweek === null) return new Set<number>();
    const picks = plannedPicks(
      stored,
      gameweek,
      new Set(players.map((p) => p.id)),
    );
    return new Set(picks?.map((p) => p.element) ?? []);
  }, [stored, gameweek, players]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  // What is left once every move planned up to then is made.
  const money = useMemo(
    () => (gameweek === null || !stored ? null : plannedMoney(normalisePlan(stored, byId), gameweek, byId)),
    [stored, gameweek, byId],
  );

  // Selling one of yours: replacements are his position, not already in your
  // team, and (unless switched off) no dearer than his price plus your bank.
  const seller =
    selling !== null && owned.has(selling) ? byId.get(selling) : undefined;
  const budget = seller
    ? Math.round((sellPrice(money?.paid, seller) + (money?.bank ?? 0)) * 10) / 10
    : null;
  const sellerRow =
    seller && benchmark
      ? differentialRow(seller, benchmark.eo, mine?.eo ?? {}, weeks)
      : null;

  const pool = players.filter((p) => {
    if (seller) {
      if (p.position !== seller.position || owned.has(p.id)) return false;
      return !(affordable && budget !== null && p.price > budget);
    }
    return position === "ALL" || p.position === position;
  });
  const rows = benchmark
    ? differentials(pool, benchmark.eo, mine?.eo ?? {}, {
        weeks,
        threshold,
        sort,
      })
    : [];
  const yours = useMemo(
    () =>
      players
        .filter((p) => owned.has(p.id))
        .sort(
          (a, b) =>
            POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position) ||
            b.price - a.price,
        ),
    [players, owned],
  );

  if (!benchmark)
    return <p className="mt-10 text-dim">{DIFFERENTIALS.empty}</p>;

  const sameBand = mine?.key === benchmark.key;

  return (
    <section className="mt-10">
      <p className="text-sm text-dim max-w-2xl">
        {rank
          ? fill(DIFFERENTIALS.rankLine, {
              rank: rank.toLocaleString("en-GB"),
              band: bandName(benchmark.label),
            })
          : DIFFERENTIALS.noRank}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Choice
          label={DIFFERENTIALS.chasing}
          options={bands.map((band) => ({ key: band.key, text: band.label }))}
          value={benchmark.key}
          onChange={(key) => setChosen(key === auto?.key ? null : key)}
        />
        <Choice
          label={DIFFERENTIALS.over}
          options={WEEKS.map((n) => ({
            key: String(n),
            text: n === 1 ? "Next GW" : `${n} GWs`,
          }))}
          value={String(weeks)}
          onChange={(key) => setWeeks(Number(key))}
        />
        <label className="flex items-center gap-2.5">
          <span className="kicker">{DIFFERENTIALS.under}</span>
          <input
            type="range"
            min={1}
            max={100}
            step={1}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            aria-valuetext={`${threshold}%`}
            className="w-40 accent-lime"
          />
          <span className="w-12 font-mono text-xs tabular-nums text-chalk">
            {threshold}%
          </span>
        </label>
        <Choice
          label={DIFFERENTIALS.sort}
          options={[
            { key: "gain", text: DIFFERENTIALS.sortGain },
            { key: "xp", text: "xP" },
          ]}
          value={sort}
          onChange={(key) => setSort(key as "gain" | "xp")}
        />
        {!seller && (
          <Choice
            label={DIFFERENTIALS.position}
            options={POSITIONS.map((p) => ({
              key: p,
              text: p === "ALL" ? "All" : p,
            }))}
            value={position}
            onChange={(key) => setPosition(key as Position | "ALL")}
          />
        )}
      </div>

      {yours.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-2.5">
            <span className="kicker">{DIFFERENTIALS.selling}</span>
            <select
              value={seller?.id ?? ""}
              onChange={(e) =>
                setSelling(e.target.value ? Number(e.target.value) : null)
              }
              className="select-flat border border-line-bright bg-ink px-2.5 py-1.5 text-sm focus:border-lime focus:outline-none"
            >
              <option value="">{DIFFERENTIALS.nobody}</option>
              {yours.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.web_name} · {p.position} · £{p.price.toFixed(1)}m
                </option>
              ))}
            </select>
          </label>
          {seller && budget !== null && (
            <label className="flex items-center gap-2 text-sm text-dim">
              <input
                type="checkbox"
                checked={affordable}
                onChange={(e) => setAffordable(e.target.checked)}
                className="accent-lime"
              />
              {fill(DIFFERENTIALS.affordable, { budget: budget.toFixed(1) })}
            </label>
          )}
        </div>
      )}

      {seller && sellerRow && (
        <p className="mt-4 text-sm text-dim max-w-2xl">
          {fill(DIFFERENTIALS.sellerLine, {
            name: seller.web_name,
            xp: sellerRow.xp.toFixed(1),
            eo: sellerRow.eo.toFixed(1),
            band: bandName(benchmark.label),
            gain: sellerRow.gain.toFixed(1),
          })}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="mt-8 text-sm text-dim">{DIFFERENTIALS.none}</p>
      ) : (
        <div tabIndex={0} className="mt-6 overflow-x-auto max-w-5xl">
          <table className="w-full min-w-[38rem] border-collapse">
            <caption className="sr-only">
              {fill(DIFFERENTIALS.caption, {
                band: bandName(benchmark.label),
                threshold,
              })}
            </caption>
            <thead>
              <tr>
                <Th align="left">Player</Th>
                <Th>£</Th>
                <Th>xP</Th>
                <Th>EO {benchmark.label}</Th>
                {!sameBand && mine && <Th>EO {mine.label}</Th>}
                <Th>Gain on them</Th>
                {sellerRow && seller && <Th>vs {seller.web_name}</Th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const player = byId.get(row.id)!;
                return (
                  <tr
                    key={row.id}
                    className="hover:bg-ink-raised transition-colors"
                  >
                    <th
                      scope="row"
                      className="text-left py-2 pr-4 border-b border-line font-normal"
                    >
                      <span className="flex items-center gap-2">
                        <Badge
                          teamCode={player.team_code}
                          team={player.team}
                          size={18}
                        />
                        <PlayerLink
                          id={player.id}
                          className="font-display font-semibold text-sm tracking-tight"
                        >
                          {player.web_name}
                        </PlayerLink>
                        <span className="font-mono text-2xs text-faint">
                          {player.team} · {player.position}
                        </span>
                        {owned.has(player.id) && (
                          <span className="border border-line-bright px-1 font-mono text-2xs uppercase tracking-wider text-dim">
                            {DIFFERENTIALS.yours}
                          </span>
                        )}
                      </span>
                    </th>
                    <Td>{player.price.toFixed(1)}</Td>
                    <Td>{row.xp.toFixed(1)}</Td>
                    <Td strong>
                      {row.eo.toFixed(1)}%
                      {!sameBand && row.rising && (
                        <span
                          className="ml-1 text-rise"
                          title={DIFFERENTIALS.risingHint}
                        >
                          ↑
                          <span className="sr-only">
                            {" "}
                            {DIFFERENTIALS.risingHint}
                          </span>
                        </span>
                      )}
                    </Td>
                    {!sameBand && mine && <Td>{row.eoMine.toFixed(1)}%</Td>}
                    <Td strong>+{row.gain.toFixed(1)}</Td>
                    {sellerRow && (
                      <Td signed={row.gain - sellerRow.gain}>
                        {signed(row.gain - sellerRow.gain)}
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-4 max-w-2xl text-xs text-faint leading-relaxed">
        {fill(DIFFERENTIALS.footnote, { band: bandName(benchmark.label) })}
      </p>
    </section>
  );
}

function Choice({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ key: string; text: string }>;
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-1.5"
    >
      <span className="kicker mr-1">{label}</span>
      {options.map((option) => {
        const on = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.key)}
            className={`px-2.5 py-1 font-mono text-xs border transition-colors ${
              on
                ? "border-lime text-lime"
                : "border-line-bright text-dim hover:text-chalk"
            }`}
          >
            {option.text}
          </button>
        );
      })}
    </div>
  );
}

function Th({
  children,
  align = "right",
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <th
      scope="col"
      className={`${align === "left" ? "text-left" : "text-right"} py-2 px-2 first:pl-0 border-b border-line whitespace-nowrap`}
    >
      <span className="kicker">{children}</span>
    </th>
  );
}

const signed = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}`;

function Td({
  children,
  strong = false,
  signed: change,
}: {
  children: React.ReactNode;
  strong?: boolean;
  /** Colours a difference: rise if positive, flare if negative. */
  signed?: number;
}) {
  const tone =
    change !== undefined
      ? change > 0.05
        ? "text-rise font-bold"
        : change < -0.05
          ? "text-flare font-bold"
          : "text-dim"
      : strong
        ? "text-chalk font-bold"
        : "text-dim";
  return (
    <td
      className={`text-right py-2 px-2 border-b border-line font-mono text-sm tabular-nums whitespace-nowrap ${tone}`}
    >
      {children}
    </td>
  );
}
