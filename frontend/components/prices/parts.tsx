"use client";

import { ChevronDown, Lock, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { PRICES } from "@/content/copy";
import { Badge } from "@/components/crest";
import { PlayerLink } from "@/components/player-link";
import { TeamIdField } from "@/components/team-id-field";
import { type Direction, type Group, lockedDays, type PriceRow, type PriceStatus, priceStatus } from "@/lib/prices";
import type { Team } from "@/lib/use-prices";
import { setTeamId } from "@/lib/use-team-id";

/** Filled for "very likely", outlined for "likely", plain for everything else. */
const STATUS_CLASS: Record<PriceStatus, string> = {
  "very-rise": "border-rise bg-rise text-ink font-semibold",
  rise: "border-rise text-rise",
  hold: "border-transparent text-dim !px-0",
  drop: "border-flare text-flare",
  "very-drop": "border-flare bg-flare text-ink font-semibold",
  calibrating: "border-transparent text-dim !px-0",
  locked: "border-line-bright text-dim",
};

export function StatusChip({ row, now }: { row: PriceRow; now: number | null }) {
  const status = priceStatus(row, now);
  const days = status === "locked" ? lockedDays(row.locked_until, now) : null;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-xs ${STATUS_CLASS[status]}`}
    >
      {status === "locked" && <Lock aria-hidden size={11} />}
      {days ? (days === 1 ? PRICES.unlocksOne : PRICES.unlocks.replace("{days}", String(days))) : PRICES.status[status]}
    </span>
  );
}

/** A flag beside a name: injured, doubtful, suspended or gone. */
function Flag({ status }: { status: string }) {
  if (status === "a") return null;
  const label = { i: "Injured", d: "Doubtful", s: "Suspended" }[status] ?? "Unavailable";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`ml-1.5 inline-block size-1.5 align-middle ${status === "d" ? "bg-caution" : "bg-flare"}`}
    />
  );
}

export function PlayerCell({ row, mine }: { row: PriceRow; mine: boolean }) {
  return (
    <th
      scope="row"
      className="sticky left-0 z-10 border-b border-r border-line bg-ink px-3 py-2 text-left transition-colors group-hover:bg-ink-raised"
    >
      <PlayerLink
        id={row.id}
        className="inline-block max-w-[9rem] truncate align-bottom font-display text-sm font-semibold tracking-tight sm:max-w-[14rem]"
      >
        {row.web_name}
      </PlayerLink>
      <Flag status={row.status} />
      <div className="flex items-center gap-1.5 whitespace-nowrap font-mono text-2xs text-faint">
        <Badge teamCode={row.team_code} team={row.team} size={12} />
        {row.team} · {row.position}
        {mine && <span className="text-lime">· {PRICES.yours}</span>}
      </div>
    </th>
  );
}

export function SortHeader({
  label,
  hint,
  active,
  ascending,
  onClick,
  left = false,
  className = "",
}: {
  label: string;
  hint?: string;
  active: boolean;
  ascending: boolean;
  onClick: () => void;
  left?: boolean;
  className?: string;
}) {
  return (
    <th
      scope="col"
      title={hint}
      aria-sort={active ? (ascending ? "ascending" : "descending") : "none"}
      className={`border-b border-line px-3 py-0 ${left ? "text-left" : "text-right"} ${className}`}
    >
      <button
        type="button"
        onClick={onClick}
        className={`w-full whitespace-nowrap py-3 transition-colors ${left ? "text-left" : "text-right"} ${
          active ? "text-lime" : "text-faint hover:text-chalk"
        }`}
      >
        <span className="relative inline-block">
          <span className="kicker !tracking-[0.12em] !text-current">{label}</span>
          <ChevronDown
            aria-hidden
            size={10}
            strokeWidth={2.5}
            className={`absolute -right-3 top-1/2 -translate-y-1/2 ${active ? "" : "opacity-0"} ${
              active && ascending ? "rotate-180" : ""
            }`}
          />
        </span>
      </button>
    </th>
  );
}

export interface Filters {
  query: string;
  direction: Direction;
  group: Group;
}

export const NO_FILTERS: Filters = { query: "", direction: "all", group: "all" };

const GROUPS: Group[] = ["all", "mine", "GKP", "DEF", "MID", "FWD"];

export function FilterBar({
  filters,
  onChange,
  onReset,
  changed,
  directions,
  count,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  onReset: () => void;
  /** Whether there is anything to reset. */
  changed: boolean;
  directions: Direction[];
  count: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
      <input
        type="search"
        value={filters.query}
        onChange={(e) => onChange({ ...filters, query: e.target.value })}
        placeholder={PRICES.search}
        aria-label={PRICES.searchLabel}
        className="w-full border border-line-bright bg-ink-raised px-3 py-1.5 text-sm placeholder:text-faint focus:border-lime focus:outline-none sm:w-64"
      />
      <Select
        label={PRICES.directionLabel}
        value={filters.direction}
        options={directions.map((d) => [d, PRICES.directions[d]])}
        onChange={(direction) => onChange({ ...filters, direction })}
      />
      <Select
        label={PRICES.groupLabel}
        value={filters.group}
        options={GROUPS.map((g) => [g, PRICES.groups[g]])}
        onChange={(group) => onChange({ ...filters, group })}
      />
      <button
        type="button"
        onClick={onReset}
        disabled={!changed}
        className="inline-flex items-center gap-1.5 border border-line-bright px-2.5 py-1.5 text-sm text-dim transition-colors enabled:hover:border-lime enabled:hover:text-chalk disabled:opacity-50"
      >
        {PRICES.reset}
        <RotateCcw aria-hidden size={13} />
      </button>
      <span className="ml-auto font-mono text-xs tabular-nums text-faint">{count}</span>
    </div>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <select
      value={value}
      aria-label={label}
      onChange={(e) => onChange(e.target.value as T)}
      className="select-flat border border-line-bright bg-ink-raised py-1.5 pl-2.5 !pr-7 text-sm focus:border-lime focus:outline-none"
    >
      {options.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Whose team the "yours" marks and the money columns are about, or a way to say. */
export function TeamLine({
  team,
  prompt,
  invalid,
  onInvalid,
}: {
  team: Team;
  /** What adding a team gets you here. */
  prompt: string;
  invalid: boolean;
  onInvalid: (v: boolean) => void;
}) {
  if (team.status === "none") {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm text-dim">
        <span>{prompt}</span>
        <TeamIdField action={PRICES.connectAction} onLoad={() => onInvalid(false)} onInvalid={() => onInvalid(true)} />
        {invalid && (
          <span role="alert" className="text-flare">
            {PRICES.badId}
          </span>
        )}
      </div>
    );
  }
  return (
    <p className="py-3 text-xs text-faint" aria-live="polite">
      {team.status === "loading" && PRICES.teamLoading}
      {team.status === "error" && <span className="text-flare">{team.message}</span>}
      {team.status === "ok" &&
        PRICES.teamLoaded
          .replace("{team}", () => team.name ?? PRICES.yourTeam)
          .replace("{gameweek}", String(team.purchases.gameweek))}{" "}
      <button type="button" onClick={() => setTeamId(null)} className="link-rule hover:text-chalk">
        {PRICES.disconnect}
      </button>
    </p>
  );
}

export function More({ shown, total, page, onMore }: { shown: number; total: number; page: number; onMore: () => void }) {
  if (shown >= total) return null;
  return (
    <button
      type="button"
      onClick={onMore}
      className="mt-4 border border-line-bright px-3 py-1.5 font-mono text-xs text-dim transition-colors hover:border-lime hover:text-chalk"
    >
      Show {Math.min(page, total - shown)} more
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-12 text-center text-sm text-dim">{children}</p>;
}
