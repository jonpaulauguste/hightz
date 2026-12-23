"use client";

import { BookingNote, RollNote } from "@/components/transfer-notes";
import { useMemo, useState } from "react";

import { Badge, PlayerPhoto } from "@/components/crest";
import { DIFFERENTIALS, PLANNER } from "@/content/copy";
import type { Suggestion } from "@/lib/plan";
import type { Outlook, RollVerdict } from "@/lib/transfer-outlook";
import type { Player, Position, TickerCell } from "@/lib/types";

const POSITIONS: Array<Position | "ALL"> = ["ALL", "GKP", "DEF", "MID", "FWD"];
/** Infinity is "Any price": a fixed top would hide whoever rises past it. */
const PRICES = [Infinity, 15, 12, 10, 8.5, 7, 6, 5.5, 5, 4.5];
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

type SortKey = "xp" | "xp5" | "price" | "owned";
const SORTS: Record<SortKey, string> = {
  xp: "xP this week",
  xp5: "xP to the end",
  price: "Price",
  owned: "Ownership",
};

export interface PanelContext {
  /** A position the list is locked to, when replacing or filling a slot. */
  position: Position | null;
  /** What the list is choosing for, in words. */
  headline: string | null;
  /** Why a player cannot be chosen right now, or null if he can. */
  reject: (player: Player) => string | null;
}

interface PanelProps {
  players: Player[];
  teams: string[];
  index: number;
  horizonLength: number;
  fixturesByTeam: Record<string, TickerCell[][]>;
  context: PanelContext;
  suggestions: Suggestion[];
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
  onCancel: () => void;
}

/**
 * The market: every player, filterable, with this week's projection and the
 * next three fixtures, plus a second tab of suggested transfers.
 *
 * When a player on the pitch is selected the list locks to his position and
 * greys out anyone unaffordable or illegal, with the reason on the row.
 */
export function PlayerPanel(props: PanelProps) {
  const [tab, setTab] = useState<"players" | "suggestions">("players");
  const [position, setPosition] = useState<Position | "ALL">("ALL");
  const [team, setTeam] = useState("ALL");
  const [maxPrice, setMaxPrice] = useState(Infinity);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("xp");

  const locked = props.context.position;
  const activePosition = locked ?? position;

  const view = `${activePosition}|${team}|${maxPrice}|${query}|${sort}|${props.index}`;
  const [paging, setPaging] = useState({ view, rows: PAGE });
  const limit = paging.view === view ? paging.rows : PAGE;

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const remaining = (p: Player) =>
      (p.proj ?? []).slice(props.index, props.horizonLength).reduce((a, b) => a + b, 0);
    const value: Record<SortKey, (p: Player) => number> = {
      xp: (p) => p.proj?.[props.index] ?? 0,
      xp5: remaining,
      price: (p) => p.price,
      owned: (p) => p.selected_by_percent,
    };

    return props.players
      .filter((p) => activePosition === "ALL" || p.position === activePosition)
      .filter((p) => team === "ALL" || p.team === team)
      .filter((p) => p.price <= maxPrice)
      .filter(
        (p) =>
          !needle ||
          p.web_name.toLowerCase().includes(needle) ||
          (p.full_name ?? "").toLowerCase().includes(needle),
      )
      .map((p) => ({ player: p, xp5: remaining(p), key: value[sort](p) }))
      .sort((a, b) => b.key - a.key);
  }, [props.players, props.index, props.horizonLength, activePosition, team, maxPrice, query, sort]);

  return (
    <section className="overflow-hidden rounded-lg border border-line bg-ink-raised">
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
            {key === "players" ? "Players" : `Suggestions${props.suggestions.length ? ` (${props.suggestions.length})` : ""}`}
          </button>
        ))}
      </div>

      {props.context.headline && (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-ink px-4 py-2.5 text-sm">
          <span className="text-chalk">{props.context.headline}</span>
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
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search players"
                className="col-span-2 sm:col-span-1 border border-line-bright bg-ink px-2.5 py-1.5 text-sm placeholder:text-faint focus:border-lime focus:outline-none"
              />
              <Select label="Club" value={team} onChange={setTeam}>
                <option value="ALL">All clubs</option>
                {props.teams.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
              <Select label="Max price" value={String(maxPrice)} onChange={(v) => setMaxPrice(Number(v))}>
                {PRICES.map((price) => (
                  <option key={price} value={price}>
                    {price === Infinity ? "Any price" : `Up to £${price.toFixed(1)}m`}
                  </option>
                ))}
              </Select>
              <Select label="Sort" value={sort} onChange={(v) => setSort(v as SortKey)}>
                {(Object.keys(SORTS) as SortKey[]).map((key) => (
                  <option key={key} value={key}>
                    {SORTS[key]}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_3rem_3rem_3.25rem] sm:grid-cols-[1fr_3rem_3rem_3.25rem_6.5rem] gap-x-2 border-b border-line px-4 py-2">
            <span className="kicker">Player</span>
            <span className="kicker text-right">xP</span>
            <span className="kicker text-right" title="Expected points from this gameweek to the end of the plan">
              xP+
            </span>
            <span className="kicker text-right">£</span>
            <span className="kicker hidden sm:block text-center">Next 3</span>
          </div>

          <ul className="max-h-[70vh] overflow-y-auto">
            {rows.slice(0, limit).map(({ player, xp5 }) => {
              const reason = props.context.reject(player);
              return (
                <li key={player.id}>
                  <button
                    type="button"
                    onClick={() => props.onChoose(player)}
                    aria-disabled={reason !== null}
                    title={reason ?? undefined}
                    className={`grid w-full grid-cols-[1fr_3rem_3rem_3.25rem] sm:grid-cols-[1fr_3rem_3rem_3.25rem_6.5rem] items-center gap-x-2 border-b border-line px-4 py-2 text-left transition-colors ${
                      reason ? "opacity-40 cursor-not-allowed" : "hover:bg-ink"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <PlayerPhoto playerCode={player.code} name={player.web_name} size={28} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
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
                        <span className="flex items-center gap-1 font-mono text-2xs text-faint">
                          <Badge teamCode={player.team_code} team={player.team} size={10} />
                          {player.team} · {player.position} · {player.selected_by_percent.toFixed(1)}%
                        </span>
                        {reason && <span className="block truncate font-mono text-2xs text-flare">{reason}</span>}
                      </span>
                    </span>
                    <span className="text-right font-mono text-sm font-bold tabular-nums">
                      {(player.proj?.[props.index] ?? 0).toFixed(1)}
                    </span>
                    <span className="text-right font-mono text-xs tabular-nums text-dim">{xp5.toFixed(1)}</span>
                    <span className="text-right font-mono text-xs tabular-nums">{player.price.toFixed(1)}</span>
                    <span className="hidden sm:flex gap-0.5">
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

function Suggestions({ suggestions, verdict, outlook, byId, onApply, differential, onDifferential, benchmarkLabel }: PanelProps) {
  const toggle = benchmarkLabel && (
    <div role="group" aria-label={DIFFERENTIALS.kind} className="mb-3 flex flex-wrap items-center gap-1.5">
      {[
        { on: false, text: DIFFERENTIALS.safe },
        { on: true, text: DIFFERENTIALS.differential },
      ].map((option) => (
        <button
          key={option.text}
          type="button"
          aria-pressed={differential === option.on}
          onClick={() => onDifferential(option.on)}
          className={`px-2.5 py-1 font-mono text-xs border transition-colors ${
            differential === option.on ? "border-lime text-lime" : "border-line-bright text-dim hover:text-chalk"
          }`}
        >
          {option.text}
        </button>
      ))}
    </div>
  );
  if (suggestions.length === 0) {
    return (
      <div className="p-4">
        {toggle}
        {verdict && <RollNote verdict={verdict} />}
        <p className="mt-3 text-sm text-dim">{PLANNER.suggestionsEmpty}</p>
      </div>
    );
  }
  return (
    <div className="p-4">
      {toggle}
      {verdict && <RollNote verdict={verdict} />}
      <p className="mt-3 text-xs text-faint leading-relaxed">
        {differential && benchmarkLabel
          ? DIFFERENTIALS.weighted.replace("{band}", benchmarkLabel)
          : PLANNER.suggestionsBlurb}
      </p>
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
                  £{out.price.toFixed(1)}m → £{incoming.price.toFixed(1)}m · {incoming.team}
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
    </div>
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
