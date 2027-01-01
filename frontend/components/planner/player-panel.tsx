"use client";

import { BookingNote, RollNote } from "@/components/transfer-notes";
import { useMemo, useRef, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { MoveSetCard } from "@/components/move-set";
import { SIZE_OPTIONS, spanOptions, Toggle } from "@/components/toggle";
import { DIFFERENTIALS, fill, PLANNER, TRANSFERS } from "@/content/copy";
import { nextThreeScore } from "@/lib/fdr";
import { type MoveSet, type Paid, sellPrice, type Suggestion } from "@/lib/plan";
import { priceCap, type PriceRange, priceRange } from "@/lib/price-range";
import type { Outlook, RollVerdict } from "@/lib/transfer-outlook";
import type { Player, Position, TickerCell } from "@/lib/types";

const POSITIONS: Array<Position | "ALL"> = ["ALL", "GKP", "DEF", "MID", "FWD"];
const PAGE = 50;

/**
 * Fixture difficulty as a thin underline rather than a filled block: a column
 * of lime, orange and red chips beside every row read as club colours and
 * drowned out the players. Literal class names, so Tailwind keeps them.
 */
const DIFFICULTY_LINE: Record<number, string> = {
  1: "border-fdr-1",
  2: "border-fdr-2",
  3: "border-fdr-3",
  4: "border-fdr-4",
  5: "border-fdr-5",
};

/**
 * Sized by the panel, not the screen: beside the pitch it is narrower than it
 * is on a tablet. Tighter columns there keep the next three fixtures in view.
 */
const ROW_COLUMNS =
  "gap-x-2 px-4 grid-cols-[1fr_3rem_3rem_3.25rem] @sm:gap-x-1.5 @sm:px-3 @sm:grid-cols-[1fr_2.25rem_2.5rem_2.25rem_5.25rem] @md:gap-x-2 @md:px-4 @md:grid-cols-[1fr_3rem_3rem_3.25rem_6.5rem]";

type SortKey = keyof typeof PLANNER.sorts;
const COLUMNS = Object.keys(PLANNER.columns) as Array<keyof typeof PLANNER.columns>;

export interface PanelContext {
  /** A position the list is locked to, when replacing or filling a slot. */
  position: Position | null;
  /** What the list is choosing for, in words. */
  headline: string | null;
  /** Why a player cannot be chosen right now, or null if he can. */
  reject: (player: Player) => string | null;
}

export type PanelTab = "players" | "suggestions";

interface PanelProps {
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  players: Player[];
  teams: string[];
  index: number;
  horizonLength: number;
  fixturesByTeam: Record<string, TickerCell[][]>;
  context: PanelContext;
  /** Everyone in the squad for the gameweek being viewed. */
  owned: Set<number>;
  suggestions: Suggestion[];
  /** The best sets of `size` transfers; empty when `size` is 1. */
  sets: MoveSet[];
  size: 1 | 2 | 3;
  onSize: (size: 1 | 2 | 3) => void;
  /** The run suggestions are judged over, out of the gameweeks left from the one viewed. */
  span: { weeks: number; remaining: number; first: number; last: number };
  onSpan: (weeks: number) => void;
  /** The squad is not complete yet, so there is nothing to transfer. */
  building: boolean;
  verdict: RollVerdict | null;
  outlook: Outlook;
  /** Whether suggestions are weighted by ownership in the band above. */
  differential: boolean;
  onDifferential: (on: boolean) => void;
  /** The band differentials are measured against, as it reads mid-sentence; null without a rank. */
  benchmarkLabel: string | null;
  byId: Map<number, Player>;
  onChoose: (player: Player) => void;
  onApply: (suggestion: Suggestion) => void;
  onApplySet: (set: MoveSet) => void;
  /** Purchase prices this gameweek, for what each sale raises. */
  paid: Paid;
  onCancel: () => void;
}

/**
 * The market: every player, filterable, with this week's projection and the
 * next three fixtures, plus a second tab of suggested transfers.
 *
 * When a player on the pitch is highlighted the list locks to his position and
 * greys out anyone unaffordable or illegal, with the reason on the row.
 */
export function PlayerPanel(props: PanelProps) {
  const { tab, onTab: setTab } = props;
  const [position, setPosition] = useState<Position | "ALL">("ALL");
  const [team, setTeam] = useState("ALL");
  // As the reader set it. Infinity is "Any price": a fixed top would hide whoever rises past it.
  const [priceLimit, setPriceLimit] = useState(Infinity);
  const [query, setQuery] = useState("");
  // Best first unless flipped: the highest figure, or the easiest fixtures.
  const [{ sort, flipped }, setOrder] = useState<{ sort: SortKey; flipped: boolean }>({ sort: "xp", flipped: false });
  // How far down the list has been opened, and the list that was for.
  const [paging, setPaging] = useState({ view: "", rows: PAGE });
  const listRef = useRef<HTMLUListElement>(null);

  function sortBy(next: SortKey, flip = false) {
    setOrder({ sort: next, flipped: flip });
    setPaging({ view: "", rows: PAGE });
    listRef.current?.scrollTo({ top: 0 });
  }

  const suggested = props.size === 1 ? props.suggestions.length : props.sets.length;
  const locked = props.context.position;
  const activePosition = locked ?? position;

  // Whoever the position and club leave, which is what the price slider spans.
  const pool = useMemo(
    () =>
      props.players
        .filter((p) => activePosition === "ALL" || p.position === activePosition)
        .filter((p) => team === "ALL" || p.team === team),
    [props.players, activePosition, team],
  );
  const range = useMemo(() => priceRange(pool), [pool]);
  const maxPrice = priceCap(priceLimit, range);

  const view = `${activePosition}|${team}|${maxPrice}|${query}|${sort}|${flipped}|${props.index}`;
  const limit = paging.view === view ? paging.rows : PAGE;

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const remaining = (p: Player) =>
      (p.proj ?? []).slice(props.index, props.horizonLength).reduce((a, b) => a + b, 0);
    const xp = (p: Player) => p.proj?.[props.index] ?? 0;
    const value: Record<SortKey, (p: Player) => number> = {
      xp,
      xp5: remaining,
      price: (p) => p.price,
      next3: (p) => nextThreeScore(props.fixturesByTeam[p.team], props.index),
      owned: (p) => p.selected_by_percent,
    };

    return pool
      .filter((p) => p.price <= maxPrice)
      .filter(
        (p) =>
          !needle ||
          p.web_name.toLowerCase().includes(needle) ||
          (p.full_name ?? "").toLowerCase().includes(needle),
      )
      .map((p) => ({ player: p, xp5: remaining(p), key: value[sort](p) }))
      .sort((a, b) => (flipped ? a.key - b.key : b.key - a.key) || xp(b.player) - xp(a.player));
  }, [pool, props.index, props.horizonLength, props.fixturesByTeam, maxPrice, query, sort, flipped]);

  return (
    <section className="@container overflow-hidden rounded-lg border border-line bg-ink-raised">
      <div className="flex border-b border-line">
        {(["players", "suggestions"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-pressed={tab === key}
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              tab === key ? "text-lime border-b-2 border-lime -mb-px" : "text-dim hover:text-chalk"
            }`}
          >
            {key === "players" ? "Players" : `Suggestions${suggested ? ` (${suggested})` : ""}`}
          </button>
        ))}
      </div>

      {props.context.headline && (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-ink px-4 py-2.5 text-sm">
          <span data-headline tabIndex={-1} className="scroll-mt-32 text-chalk focus:outline-none">
            {props.context.headline}
          </span>
          <button type="button" onClick={props.onCancel} className="font-mono text-xs text-faint hover:text-chalk">
            Cancel
          </button>
        </div>
      )}

      {tab === "suggestions" ? (
        <Suggestions {...props} />
      ) : (
        <>
          <div className="space-y-3 border-b border-line p-4">
            <div className="flex flex-wrap gap-y-2">
              {POSITIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  disabled={locked !== null && option !== locked}
                  onClick={() => setPosition(option)}
                  aria-pressed={activePosition === option}
                  className={`font-mono text-xs px-2.5 py-1 border -ml-px first:ml-0 rounded-none first:rounded-l-md last:rounded-r-md transition-colors disabled:opacity-30 ${
                    activePosition === option
                      ? "bg-lime text-ink border-lime"
                      : "border-line-bright text-dim hover:text-chalk"
                  }`}
                >
                  {option === "ALL" ? "All" : option}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 @md:grid-cols-3">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search players"
                className="col-span-2 @md:col-span-1 border border-line-bright bg-ink px-2.5 py-1.5 text-sm placeholder:text-faint focus:border-lime focus:outline-none"
              />
              <Select label="Club" value={team} onChange={setTeam}>
                <option value="ALL">All clubs</option>
                {props.teams.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
              <Select label={PLANNER.sortLabel} value={sort} onChange={(v) => sortBy(v as SortKey)}>
                {(Object.keys(PLANNER.sorts) as SortKey[]).map((key) => (
                  <option key={key} value={key}>
                    {PLANNER.sorts[key]}
                  </option>
                ))}
              </Select>
            </div>
            <PriceSlider range={range} value={maxPrice} onChange={setPriceLimit} />
          </div>

          <div className={`grid ${ROW_COLUMNS} border-b border-line`}>
            <span className="kicker self-center">{PLANNER.listPlayer}</span>
            {COLUMNS.map((column) => (
              <SortHeading
                key={column}
                column={column}
                active={sort === column}
                flipped={flipped}
                onClick={() => sortBy(column, sort === column && !flipped)}
              />
            ))}
          </div>

          {rows.length === 0 && <p className="border-b border-line p-4 text-sm text-dim">{PLANNER.listEmpty}</p>}
          <ul ref={listRef} className="max-h-[70vh] overflow-y-auto">
            {rows.slice(0, limit).map(({ player, xp5 }) => {
              const reason = props.context.reject(player);
              // Part by part rather than the whole row, which would fade his "In squad" tag too.
              const fade = reason ? "opacity-40" : "";
              return (
                <li key={player.id}>
                  <button
                    type="button"
                    onClick={() => props.onChoose(player)}
                    aria-disabled={reason !== null}
                    title={reason ?? undefined}
                    className={`grid w-full ${ROW_COLUMNS} items-center border-b border-line py-2 text-left transition-colors ${
                      reason ? "cursor-not-allowed" : "hover:bg-ink"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <PlayerPhoto playerCode={player.code} name={player.web_name} size={28} className={fade} />
                      <span className="min-w-0">
                        <span className={`flex items-center gap-1.5 ${fade}`}>
                          <span className="truncate text-sm font-semibold tracking-tight">{player.web_name}</span>
                          {player.status !== "a" && (
                            <span role="img"
                              aria-label="Flagged"
                              className={`size-1.5 shrink-0 rounded-full ${
                                (player.chance_of_playing_next_round ?? 0) >= 50 ? "bg-caution" : "bg-flare"
                              }`}
                            />
                          )}
                        </span>
                        <span className={`flex items-center gap-1 font-mono text-2xs text-faint ${fade}`}>
                          <Badge teamCode={player.team_code} team={player.team} size={10} />
                          {player.team} · {player.position} · {player.selected_by_percent.toFixed(1)}%
                        </span>
                        {/* On its own line, where a refusal goes: beside his name it would cut the name short. */}
                        {props.owned.has(player.id) ? (
                          <span className="mt-0.5 block w-fit border border-line-bright px-1 font-mono text-2xs uppercase tracking-wider text-lime">
                            {PLANNER.inSquad}
                          </span>
                        ) : (
                          reason && <span className={`block truncate font-mono text-2xs text-flare ${fade}`}>{reason}</span>
                        )}
                      </span>
                    </span>
                    <span className={`text-right font-mono text-sm font-bold tabular-nums ${fade}`}>
                      {(player.proj?.[props.index] ?? 0).toFixed(1)}
                    </span>
                    <span className={`text-right font-mono text-xs tabular-nums text-dim ${fade}`}>{xp5.toFixed(1)}</span>
                    <span className={`text-right font-mono text-xs tabular-nums ${fade}`}>{player.price.toFixed(1)}</span>
                    <span className={`hidden @sm:flex gap-0.5 ${fade}`}>
                      {[0, 1, 2].map((offset) => {
                        const cells = props.fixturesByTeam[player.team]?.[props.index + offset];
                        if (cells === undefined) return <span key={offset} className="flex-1" />;
                        if (cells.length === 0) {
                          return (
                            <span key={offset} className="flex-1 bg-ink py-0.5 text-center font-mono text-2xs text-faint">
                              —
                            </span>
                          );
                        }
                        return (
                          <span key={offset} className="flex flex-1 flex-col gap-px">
                            {cells.map((cell) => (
                              <span
                                key={`${cell.opponent}-${cell.isHome}`}
                                className={`border-b-2 bg-ink py-0.5 text-center font-mono text-2xs text-dim ${DIFFICULTY_LINE[Math.round(cell.difficulty)] ?? DIFFICULTY_LINE[3]}`}
                                title={`Difficulty ${cell.difficulty} of 5`}
                              >
                                {cell.isHome ? cell.opponent.toUpperCase() : cell.opponent.toLowerCase()}
                              </span>
                            ))}
                          </span>
                        );
                      })}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="font-mono text-xs text-faint tabular-nums">
              {Math.min(limit, rows.length)} of {rows.length}
            </span>
            {rows.length > limit && (
              <button
                type="button"
                onClick={() => setPaging({ view, rows: limit + PAGE })}
                className="font-mono text-xs px-3 py-1.5 border border-line-bright text-dim hover:text-chalk hover:border-lime transition-colors"
              >
                Show {Math.min(PAGE, rows.length - limit)} more
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** All the way up is no limit at all, so it still is when the range changes. */
function PriceSlider({
  range,
  value,
  onChange,
}: {
  range: PriceRange | null;
  value: number;
  onChange: (limit: number) => void;
}) {
  const text = !range || value >= range.max ? PLANNER.anyPrice : fill(PLANNER.priceUpTo, { price: value.toFixed(1) });
  return (
    <label className="flex items-center gap-3">
      <span className="kicker">{PLANNER.priceLabel}</span>
      <input
        type="range"
        min={range?.min}
        max={range?.max}
        step={0.1}
        value={range ? value : 0}
        disabled={!range || range.min === range.max}
        onChange={(e) => {
          const next = Number(e.target.value);
          onChange(range && next >= range.max ? Infinity : next);
        }}
        aria-label={PLANNER.priceLabel}
        aria-valuetext={text}
        className="min-w-0 flex-1 cursor-pointer accent-lime disabled:cursor-not-allowed disabled:opacity-40"
      />
      {/* Sized for the longest wording, so the track keeps its length as it changes. */}
      <span className="w-24 text-right font-mono text-xs tabular-nums text-chalk">{text}</span>
    </label>
  );
}

function SortHeading({
  column,
  active,
  flipped,
  onClick,
}: {
  column: (typeof COLUMNS)[number];
  active: boolean;
  flipped: boolean;
  onClick: () => void;
}) {
  const [best, worst] =
    column === "next3"
      ? [PLANNER.easiestFirst, PLANNER.hardestFirst]
      : [PLANNER.highestFirst, PLANNER.lowestFirst];
  return (
    <button
      type="button"
      onClick={onClick}
      title={PLANNER.columnHints[column]}
      aria-label={fill(active ? PLANNER.sortedBy : PLANNER.sortBy, {
        column: PLANNER.columns[column],
        sort: PLANNER.sorts[column],
        direction: flipped ? worst : best,
      })}
      className={`kicker min-w-0 items-center gap-0.5 whitespace-nowrap py-2 transition-colors ${
        column === "next3" ? "hidden justify-center @sm:flex" : "flex justify-end"
      } ${active ? "text-lime" : "hover:text-chalk"}`}
    >
      {/* Before the label, so the label stays level with the figures under it. */}
      {active && (
        <span aria-hidden className="tracking-normal">
          {flipped ? "▲" : "▼"}
        </span>
      )}
      {PLANNER.columns[column]}
    </button>
  );
}

function Suggestions(props: PanelProps) {
  const { suggestions, sets, size, span, verdict, outlook, byId, differential, benchmarkLabel } = props;
  const { weeks, remaining, first, last } = span;
  const judged =
    weeks === 1
      ? fill(PLANNER.spanOne, { first })
      : weeks === remaining
        ? PLANNER.spanAll
        : fill(PLANNER.spanSome, { first, last });

  const empty = props.building
    ? PLANNER.suggestionsBuilding
    : size > 1
      ? sets.length === 0 &&
        fill(TRANSFERS.noSets, { size, span: weeks === 1 ? "gameweek" : `${weeks} gameweeks` })
      : suggestions.length === 0 &&
        (weeks === remaining && weeks > 1
          ? PLANNER.suggestionsEmpty
          : fill(PLANNER.suggestionsEmptySpan, { span: judged }));

  return (
    <div className="p-4">
      <div className="space-y-2">
        <Toggle
          label={TRANSFERS.moves}
          options={SIZE_OPTIONS}
          value={size}
          onChange={(n) => props.onSize(n as 1 | 2 | 3)}
        />
        <Toggle label={TRANSFERS.over} options={spanOptions(remaining)} value={weeks} onChange={props.onSpan} />
        {benchmarkLabel && (
          <Toggle
            label={DIFFERENTIALS.kind}
            options={[
              { key: 0, text: DIFFERENTIALS.safe },
              { key: 1, text: DIFFERENTIALS.differential },
            ]}
            value={differential ? 1 : 0}
            onChange={(n) => props.onDifferential(n === 1)}
          />
        )}
      </div>
      {verdict && <RollNote verdict={verdict} />}
      {empty ? (
        <p className="mt-3 text-sm text-dim">{empty}</p>
      ) : (
        <>
          <p className="mt-3 text-xs text-faint leading-relaxed">
            {fill(size > 1 ? PLANNER.setsBlurb : PLANNER.suggestionsBlurb, { size, span: judged })}
            {differential && benchmarkLabel && ` ${fill(DIFFERENTIALS.weighted, { band: benchmarkLabel })}`}
          </p>
          {size > 1 ? (
            <ol className="mt-3 grid gap-px overflow-hidden rounded-lg border border-line bg-line">
              {sets.map((set) => (
                <MoveSetCard
                  narrow
                  key={set.moves.map((m) => `${m.out}-${m.in}`).join()}
                  set={set}
                  byId={byId}
                  outlook={outlook}
                  paid={props.paid}
                  span={weeks === 1 ? `GW${first}` : `${weeks} GWs`}
                  gainOn={fill(DIFFERENTIALS.gainOn, { band: benchmarkLabel ?? "" })}
                >
                  <button
                    type="button"
                    onClick={() => props.onApplySet(set)}
                    className="shrink-0 font-mono text-xs px-2.5 py-1.5 border border-line-bright text-dim hover:text-ink hover:bg-lime hover:border-lime transition-colors"
                  >
                    {PLANNER.makeAll}
                  </button>
                </MoveSetCard>
              ))}
            </ol>
          ) : (
            <SingleMoves {...props} />
          )}
        </>
      )}
    </div>
  );
}

function SingleMoves({ suggestions, outlook, byId, paid, onApply, benchmarkLabel }: PanelProps) {
  return (
    <ul className="mt-3 space-y-2">
      {suggestions.map((s) => {
        const out = byId.get(s.out);
        const incoming = byId.get(s.in);
        if (!out || !incoming) return null;
        const hit = s.net !== s.gain;
        return (
          <li key={`${s.out}-${s.in}`} className="flex items-center gap-3 rounded-md border border-line bg-ink px-3 py-2.5">
            <div className="min-w-0 flex-1 text-sm">
              <span className="text-dim line-through decoration-flare/70">{out.web_name}</span>
              <span className="mx-1.5 text-faint" aria-hidden>
                →
              </span>
              <span className="font-semibold text-chalk">{incoming.web_name}</span>
              <div className="mt-0.5 font-mono text-2xs text-faint">
                £{sellPrice(paid, out).toFixed(1)}m → £{incoming.price.toFixed(1)}m · {incoming.team}
              </div>
              <BookingNote player={incoming} outlook={outlook} />
              <BookingNote player={out} outlook={outlook} />
            </div>
            <div className="text-right font-mono tabular-nums">
              {s.rankGain !== undefined ? (
                <>
                  <div className="text-sm font-bold text-chalk" title={`Points gained ${DIFFERENTIALS.gainOn.replace("{band}", benchmarkLabel ?? "")}`}>
                    {s.rankGain > 0 ? "+" : ""}
                    {s.rankGain.toFixed(1)}
                  </div>
                  <div className="text-2xs text-faint">
                    {s.gain >= 0 ? "+" : ""}
                    {s.gain.toFixed(1)} xP{hit ? " · −4" : ""}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-sm font-bold text-rise">+{s.gain.toFixed(1)}</div>
                  {hit && <div className="text-2xs text-flare">{s.net.toFixed(1)} after −4</div>}
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => onApply(s)}
              className="font-mono text-xs px-2.5 py-1.5 border border-line-bright text-dim hover:text-ink hover:bg-lime hover:border-lime transition-colors"
            >
              Make
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="select-flat border border-line-bright bg-ink px-2.5 py-1.5 text-sm focus:border-lime focus:outline-none"
    >
      {children}
    </select>
  );
}
