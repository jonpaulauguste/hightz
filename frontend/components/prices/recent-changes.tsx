"use client";

import { useMemo, useState } from "react";

import { PRICES } from "@/content/copy";
import { shortDate } from "@/lib/format";
import { boardRows, matches, pounds } from "@/lib/prices";
import { usePrices, usePurchases } from "@/lib/use-prices";
import { useTeamId } from "@/lib/use-team-id";

import { Empty, FilterBar, More, NO_FILTERS, PlayerCell, SortHeader, TeamLine } from "./parts";

const PAGE = 50;
type Key = "player" | "date" | "change" | "from" | "to";
const OPENING: { key: Key; ascending: boolean } = { key: "date", ascending: false };

/** Every price change FPL lists, newest first. */
export function RecentChanges() {
  const { players, changes, failed, live } = usePrices(null);
  const team = usePurchases(useTeamId());
  const purchases = team.status === "ok" ? team.purchases : null;

  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState(OPENING);
  const [limit, setLimit] = useState(PAGE);
  const [badId, setBadId] = useState(false);

  const all = useMemo(() => {
    const byId = new Map(boardRows(players, purchases).map((row) => [row.id, row]));
    return (changes ?? []).flatMap((change) => {
      const row = byId.get(change.id);
      return row ? [{ ...change, row, step: change.to - change.from, when: Date.parse(change.at) }] : [];
    });
  }, [players, changes, purchases]);

  const visible = useMemo(() => {
    const way = sort.ascending ? 1 : -1;
    return all
      .filter(
        ({ row, step }) =>
          matches(row, row.mine, filters.query, filters.group) &&
          (filters.direction === "all" || (filters.direction === "rise" ? step > 0 : step < 0)),
      )
      .sort((a, b) => {
        const order =
          sort.key === "player"
            ? a.row.web_name.localeCompare(b.row.web_name, "en")
            : sort.key === "date"
              ? a.when - b.when
              : sort.key === "change"
                ? a.step - b.step
                : a[sort.key] - b[sort.key];
        return order * way || b.when - a.when || b.step - a.step || a.id - b.id;
      });
  }, [all, filters, sort]);

  const heading = (key: Key) => ({
    label: PRICES.changeColumns[key],
    active: sort.key === key,
    ascending: sort.ascending,
    onClick: () => {
      setLimit(PAGE);
      setSort((old) => (old.key === key ? { key, ascending: !old.ascending } : { key, ascending: key === "player" }));
    },
  });
  const cell = "border-b border-line px-3 py-2 text-right whitespace-nowrap font-mono text-sm tabular-nums";

  return (
    <section aria-label={PRICES.recent}>
      <div className="rule">
        <TeamLine team={team} prompt={PRICES.connectChanges} invalid={badId} onInvalid={setBadId} />
      </div>
      <FilterBar
        filters={filters}
        onChange={(next) => {
          setFilters(next);
          setLimit(PAGE);
        }}
        onReset={() => {
          setFilters(NO_FILTERS);
          setSort(OPENING);
          setLimit(PAGE);
        }}
        changed={filters !== NO_FILTERS || sort !== OPENING}
        directions={["all", "rise", "drop"]}
        count={changes ? `${visible.length} of ${all.length}` : ""}
      />
      <div tabIndex={0} role="region" aria-label={PRICES.recent} className="relative overflow-x-auto rule">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <SortHeader {...heading("player")} left className="sticky left-0 z-10 border-r bg-ink" />
              <SortHeader {...heading("date")} />
              <SortHeader {...heading("change")} />
              <SortHeader {...heading("from")} />
              <SortHeader {...heading("to")} />
            </tr>
          </thead>
          <tbody>
            {visible.slice(0, limit).map((change) => (
              <tr key={`${change.id}-${change.at}`} className="group transition-colors hover:bg-ink-raised">
                <PlayerCell row={change.row} mine={change.row.mine} />
                <td className={`${cell} text-dim`}>{shortDate(change.at)}</td>
                <td className={`${cell} font-bold ${change.step > 0 ? "text-rise" : "text-flare"}`}>
                  {change.step > 0 ? "+" : "−"}
                  {pounds(Math.abs(change.step))}
                </td>
                <td className={`${cell} text-dim`}>{pounds(change.from)}</td>
                <td className={cell}>{pounds(change.to)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {changes === null ? (
        <Empty>{failed || live ? PRICES.changesFailed : PRICES.loading}</Empty>
      ) : (
        visible.length === 0 && (
          <Empty>{filters.group === "mine" && !purchases ? PRICES.mineNeedsTeam : PRICES.noChanges}</Empty>
        )
      )}
      <More
        shown={Math.min(limit, visible.length)}
        total={visible.length}
        page={PAGE}
        onMore={() => setLimit((n) => n + PAGE)}
      />
    </section>
  );
}
