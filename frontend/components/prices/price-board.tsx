"use client";

import { TrendingDown, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";

import { PRICES } from "@/content/copy";
import { Digits, useNowSeconds } from "@/components/countdown";
import { shortDate, time, ukZoneLabel } from "@/lib/format";
import {
  beforeLastChange,
  boardRows,
  type BoardRow,
  clock,
  inDirection,
  matches,
  nextChange,
  percent,
  pounds,
  type PricePayload,
  type Sort,
  type SortKey,
  sortRows,
} from "@/lib/prices";
import { usePrices, usePurchases } from "@/lib/use-prices";
import { useTeamId } from "@/lib/use-team-id";

import { Empty, FilterBar, More, NO_FILTERS, PlayerCell, SortHeader, StatusChip, TeamLine } from "./parts";

const PAGE = 50;
const OPENING: Sort = { key: "magnitude", ascending: false };

/** Every player's progress towards a price change, and the clock to the next one. */
export function PriceBoard({ fallback }: { fallback: PricePayload | null }) {
  const { payload, players, live, failed } = usePrices(fallback);
  const team = usePurchases(useTeamId());
  const purchases = team.status === "ok" ? team.purchases : null;

  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState(OPENING);
  const [limit, setLimit] = useState(PAGE);
  const [badId, setBadId] = useState(false);

  // To the minute: locks end on a date, and the list need not re-sort every second.
  const seconds = useNowSeconds();
  const minute = seconds === null ? null : Math.floor(seconds / 60) * 60_000;

  // FPL leaves out players who have gone from the league, unless you still own him.
  const rows = useMemo(
    () => boardRows(players, purchases).filter((row) => row.status !== "u" || row.mine),
    [players, purchases],
  );
  const visible = useMemo(
    () =>
      sortRows(
        rows.filter(
          (row) => matches(row, row.mine, filters.query, filters.group) && inDirection(row, filters.direction, minute),
        ),
        sort,
      ),
    [rows, filters, sort, minute],
  );

  function sortBy(key: SortKey) {
    setLimit(PAGE);
    setSort((old) =>
      old.key === key ? { key, ascending: !old.ascending } : { key, ascending: key === "player" },
    );
  }
  const heading = (key: SortKey) => ({
    label: PRICES.columns[key],
    hint: PRICES.hints[key],
    active: sort.key === key,
    ascending: sort.ascending,
    onClick: () => sortBy(key),
  });

  return (
    <section aria-label={PRICES.predictions}>
      <Clock payload={payload} live={live} failed={failed} />
      <TeamLine team={team} prompt={PRICES.connect} invalid={badId} onInvalid={setBadId} />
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
        directions={["all", "rise", "drop", "locked"]}
        count={payload ? `${visible.length} of ${rows.length}` : ""}
      />

      <div tabIndex={0} role="region" aria-label={PRICES.predictions} className="relative overflow-x-auto rule">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <SortHeader {...heading("player")} left className="sticky left-0 z-10 border-r bg-ink" />
              <SortHeader {...heading("status")} left />
              <SortHeader {...heading("progress")} />
              <SortHeader {...heading("projected")} />
              <SortHeader {...heading("net")} />
              <SortHeader {...heading("cost")} />
              {purchases && (
                <>
                  <SortHeader {...heading("paid")} />
                  <SortHeader {...heading("sell")} />
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.slice(0, limit).map((row) => (
              <Row key={row.id} row={row} now={minute} money={purchases !== null} />
            ))}
          </tbody>
        </table>
      </div>

      {payload === null ? (
        <Empty>{failed ? PRICES.failed : PRICES.loading}</Empty>
      ) : (
        visible.length === 0 && (
          <Empty>{filters.group === "mine" && !purchases ? PRICES.mineNeedsTeam : PRICES.nobody}</Empty>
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

function Row({ row, now, money }: { row: BoardRow; now: number | null; money: boolean }) {
  const cell = "border-b border-line px-3 py-2 text-right whitespace-nowrap font-mono text-sm tabular-nums";
  const tenths = (value: number | null) => (value === null ? "—" : pounds(value));
  return (
    <tr className="group transition-colors hover:bg-ink-raised">
      <PlayerCell row={row} mine={row.mine} />
      <td className="border-b border-line px-3 py-2">
        <StatusChip row={row} now={now} />
      </td>
      <td className={cell}>
        <Progress value={row.progress} />
      </td>
      <td className={`${cell} ${tone(row.projected)}`}>{percent(row.projected)}</td>
      <td className={`${cell} text-dim`}>
        <Trend net={row.net} />
      </td>
      <td className={cell}>{pounds(row.cost)}</td>
      {money && (
        <>
          <td className={`${cell} text-dim`}>{tenths(row.paid)}</td>
          <td className={`${cell} text-dim`}>{tenths(row.sell)}</td>
        </>
      )}
    </tr>
  );
}

const tone = (value: number) => (value > 0 ? "text-rise" : value < 0 ? "text-flare" : "text-dim");

/** The figure over a bar that is full when a change is due. */
function Progress({ value }: { value: number }) {
  return (
    <span className="inline-block min-w-[4.5rem]">
      <span className={`font-bold ${tone(value)}`}>{percent(value)}</span>
      <span aria-hidden className="mt-1 block h-0.5 bg-line-bright">
        <span
          className={`ml-auto block h-full ${value > 0 ? "bg-rise" : "bg-flare"}`}
          style={{ width: `${Math.min(100, Math.abs(value))}%` }}
        />
      </span>
    </span>
  );
}

function Trend({ net }: { net: number }) {
  if (net === 0) return <>—</>;
  const Icon = net > 0 ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex items-center gap-2">
      <Icon aria-hidden size={14} className={net > 0 ? "text-rise" : "text-flare"} />
      <span className="sr-only">{net > 0 ? PRICES.up : PRICES.down}</span>
      {net > 0 ? "+" : "−"}
      {Math.abs(net).toLocaleString("en-GB")}
    </span>
  );
}

/** Time to the next change, and how fresh the figures are. */
function Clock({ payload, live, failed }: { payload: PricePayload | null; live: boolean; failed: boolean }) {
  const seconds = useNowSeconds();
  const now = seconds === null ? null : seconds * 1000;
  const next = now === null || payload === null ? null : nextChange(payload.deadlines, now);
  // Not while the first request is out: the snapshot is about to be replaced.
  const stale = (live || failed) && now !== null && payload !== null && beforeLastChange(payload.updated_at, payload.deadlines, now);

  return (
    <div className="rule flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b py-5">
      <div>
        <h2 className="kicker">{PRICES.next}</h2>
        <div role="timer" className="figure mt-3 text-[clamp(2.25rem,7vw,3.5rem)] text-chalk">
          {next === null || now === null ? "--:--:--" : <Digits value={clock(next - now)} />}
        </div>
        <p className="mt-3 min-h-4 font-mono text-xs text-faint">{next !== null && changeTime(next)}</p>
      </div>
      <div className="max-w-md font-mono text-xs leading-relaxed text-faint sm:text-right">
        {payload?.updated_at && (
          <p>
            {PRICES.updated} {shortDate(payload.updated_at)} {time(payload.updated_at)} {ukZoneLabel(payload.updated_at)}
          </p>
        )}
        <p>{PRICES.cadence}</p>
        {payload && (stale || failed) && (
          <p role="status" className="text-caution">
            {stale ? PRICES.stale : PRICES.offline}
          </p>
        )}
      </div>
    </div>
  );
}

/** "At 20:00 your time (00:00 GMT)", or only the UK time for a reader who is on it. */
function changeTime(at: number): string {
  const iso = new Date(at).toISOString();
  const uk = `${time(iso)} ${ukZoneLabel(iso)}`;
  const local = new Date(at);
  const here = [local.getHours(), local.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
  return here === time(iso)
    ? PRICES.atUk.replace("{uk}", uk)
    : PRICES.atLocal.replace("{local}", here).replace("{uk}", uk);
}
