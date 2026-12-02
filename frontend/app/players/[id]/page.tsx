import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge, PlayerPhoto } from "@/components/crest";
import { DayChart } from "@/components/player/day-chart";
import { fill, PLAYER } from "@/content/copy";
import {
  buildTicker,
  getCaptain,
  getCleanSheets,
  getEo,
  getFixtures,
  getGameweeks,
  getLineups,
  getNextGameweek,
  getPlayerGameweeks,
  getPlayerLuck,
  getPlayers,
  getPriceHistory,
  getTeams,
} from "@/lib/data";
import { oneIn, signed } from "@/lib/luck";
import { pct } from "@/lib/match";
import { describeDuties, duties } from "@/lib/set-pieces";
import {
  bandShares,
  headlineStats,
  percentileRows,
  seasonColumns,
  seasonRows,
  seriesSummary,
} from "@/lib/player";
import type { Player } from "@/lib/types";

/** Gameweeks of fixtures and expected points shown: the planner's horizon. */
const AHEAD = 10;

/** Players built ahead of time; everyone else renders on first visit. */
const PRERENDERED = 30;

/**
 * Build the most-owned players' pages; render the rest when first asked for.
 *
 * Every deployment carries its own copy of every prerendered page. All 667
 * came to about 219MB a deploy (the HTML, the React payload and the router's
 * prefetch segments), and at two deploys a day that alone would fill Hobby's
 * 10GB of deployment storage within weeks (docs/architecture.md). The thirty
 * most-owned players are the pages people open most. Anyone else is rendered
 * by a function on the first visit and cached from then on: the data only
 * changes with a new deployment, so there is nothing to revalidate.
 */
export function generateStaticParams() {
  return [...getPlayers()]
    .sort((a, b) => b.selected_by_percent - a.selected_by_percent)
    .slice(0, PRERENDERED)
    .map((player) => ({ id: String(player.id) }));
}

function find(id: string): Player | undefined {
  return getPlayers().find((player) => String(player.id) === id);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const player = find((await params).id);
  if (!player) return { title: "Player not found — Hightz" };
  return {
    title: `${player.full_name} — Hightz`,
    description: `${player.full_name}'s Fantasy Premier League numbers: projected points, form, expected goals and assists, ownership and price.`,
  };
}

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const player = find((await params).id);
  if (!player) notFound();

  const players = getPlayers();
  const teams = getTeams();
  const club = teams.find((t) => t.short_name === player.team);
  const gameweeks = getGameweeks();
  const nextGameweek = getNextGameweek();
  const horizon = gameweeks
    .filter((gw) => (nextGameweek ? gw.id >= nextGameweek.id : gw.finished === 0))
    .map((gw) => gw.id)
    .slice(0, AHEAD);
  const ticker = buildTicker(getFixtures(), teams, horizon).get(player.team);

  const season = seasonRows(getPlayerGameweeks(), player.id, teams);
  const luck = getPlayerLuck()[String(player.id)];
  const percentiles = percentileRows(player, players);
  const bands = bandShares(getEo(), player.id);
  const history = getPriceHistory();
  const series = history.players[String(player.id)];
  const price = series ? seriesSummary(series.price, history.days) : null;

  const captaincy = getCaptain().options.find((o) => o.id === player.id);
  const fixture = getLineups().fixtures.find((f) => f.home.team === player.team || f.away.team === player.team);
  const side = fixture ? (fixture.home.team === player.team ? fixture.home : fixture.away) : undefined;
  const starting = side?.xi.find((p) => p.id === player.id);
  const benched = side ? [...side.risks, ...side.pushing].find((p) => p.id === player.id) : undefined;
  const maxPoints = Math.max(10, ...season.map((r) => r.points));
  const columns = seasonColumns(player.position);
  const setPieceDuties = duties(player, players);
  // Clean sheets are worth 4 to a defender or keeper and 1 to a midfielder;
  // only the first two get the odds on their fixture grid.
  const defensive = player.position === "DEF" || player.position === "GKP";
  const cleanSheets = defensive ? (getCleanSheets().teams[player.team] ?? []) : [];

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <Link href="/players" className="link-rule text-sm text-dim">
        <span aria-hidden>←</span> All players
      </Link>

      <header className="mt-8 flex flex-wrap items-end gap-6">
        <PlayerPhoto playerCode={player.code} name={player.web_name} size={96} />
        <div className="min-w-0">
          <div className="kicker">
            {player.position} · £{player.price.toFixed(1)}m · {player.selected_by_percent.toFixed(1)}% owned
          </div>
          <h1 className="mt-2 font-display text-[clamp(2.25rem,5vw,4rem)] font-black tracking-[-0.04em] leading-[0.95]">
            {player.web_name}
          </h1>
          {setPieceDuties.length > 0 && (
            <p className="mt-2 font-mono text-xs text-lime">
              {fill(PLAYER.setPieces, { duties: describeDuties(setPieceDuties) })}
            </p>
          )}
          <div className="mt-2 flex items-center gap-2 text-dim">
            {player.full_name} ·
            <Link href={`/teams/${player.team.toLowerCase()}`} className="inline-flex items-center gap-1.5 hover:text-lime">
              <Badge teamCode={player.team_code} team={player.team} size={18} />
              {club?.name ?? player.team}
            </Link>
          </div>
        </div>
      </header>

      {player.news && (
        <p className="mt-6 max-w-2xl border-l-2 border-flare pl-4 text-sm text-dim">
          {player.news}
          {player.chance_of_playing_next_round !== null && (
            <span className="text-faint"> · {player.chance_of_playing_next_round}% chance of playing</span>
          )}
        </p>
      )}

      <div className="mt-8 rule flex flex-wrap gap-x-10 gap-y-4 pt-4">
        {headlineStats(player, season).map((stat) => (
          <Stat key={stat.label} label={stat.label} value={stat.value} />
        ))}
      </div>

      <div className="mt-12 grid gap-12 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-12">
          {/* Next ten: fixtures and the Scout's expected points, one cell a week. */}
          <section>
            <h2 className="kicker">Next {horizon.length} gameweeks</h2>
            <p className="mt-1 text-xs text-faint">{defensive ? PLAYER.nextDefensive : PLAYER.next}</p>
            <div className="mt-3 grid grid-cols-5 gap-1 sm:grid-cols-10">
              {horizon.map((gw, i) => {
                const cells = ticker?.get(gw) ?? [];
                return (
                  <div key={gw} className="rounded-md border border-line bg-ink-raised px-1.5 py-2 text-center">
                    <div className="font-mono text-[0.5625rem] text-faint">GW{gw}</div>
                    <div className="mt-1 truncate font-mono text-[0.6875rem] text-dim">
                      {cells.length === 0
                        ? "—"
                        : cells.map((c) => (c.isHome ? c.opponent.toUpperCase() : c.opponent.toLowerCase())).join(" ")}
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold tabular-nums text-lime">
                      {(player.proj?.[i] ?? 0).toFixed(1)}
                    </div>
                    {defensive && (
                      <div className="mt-0.5 font-mono text-[0.625rem] tabular-nums text-rise" title="Clean-sheet chance">
                        {cleanSheets
                          .filter((f) => f.round === gw)
                          .map((f) => `${Math.round(f.p * 100)}%`)
                          .join(" ") || "—"}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Game by game: a table, with points drawn as a bar so the run of
              form reads at a glance down the column. */}
          <section>
            <h2 className="kicker">This season</h2>
            <p className="mt-1 text-xs text-faint">{PLAYER.season}</p>
            {season.length === 0 ? (
              <p className="mt-3 text-sm text-faint">{PLAYER.empty}</p>
            ) : (
              <div tabIndex={0} className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[34rem] border-collapse font-mono text-xs tabular-nums [&_td]:border-b [&_td]:border-line [&_td]:py-1.5 [&_td]:pr-3 [&_th]:border-b [&_th]:border-line [&_th]:py-2 [&_th]:pr-3">
                  <thead>
                    <tr className="text-left">
                      {["GW", "Opp", "Min", "Points", ...columns.map((c) => c.label)].map((h, i) => (
                        <th key={h} scope="col" className={i >= 4 ? "text-right" : undefined}>
                          <span className="kicker">{h}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {season.map((row) => (
                      <tr key={`${row.round}-${row.opponent}`}>
                        <td className="text-faint">{row.round}</td>
                        <td className="text-dim">
                          {row.isHome ? row.opponent.toUpperCase() : row.opponent.toLowerCase()}
                        </td>
                        <td className="text-dim">{row.minutes}</td>
                        <td className="w-[35%]">
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 flex-1 bg-line">
                              <span
                                className="block h-full rounded-r-sm bg-lime"
                                style={{ width: `${(Math.max(row.points, 0) / maxPoints) * 100}%` }}
                              />
                            </span>
                            <span className="w-6 text-right font-bold text-chalk">{row.points}</span>
                          </span>
                        </td>
                        {columns.map((column) => (
                          <td
                            key={column.label}
                            className={`text-right ${column.earned?.(row) ? "font-bold text-rise" : "text-dim"}`}
                          >
                            {column.cell(row)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {series && price && (
            <section>
              <h2 className="kicker">Price and ownership</h2>
              <p className="mt-1 text-xs text-faint">{PLAYER.price}</p>
              <p className="mt-3 text-sm text-dim">
                £{price.first.toFixed(1)}m → <span className="text-chalk">£{price.last.toFixed(1)}m</span>
                {price.change !== 0 && (
                  <span className={price.change > 0 ? "text-rise" : "text-flare"}>
                    {" "}
                    ({price.change > 0 ? "+" : "−"}£{Math.abs(price.change).toFixed(1)}m)
                  </span>
                )}
                {" "}since the first snapshot.
              </p>
              <div className="mt-4 grid gap-8 md:grid-cols-2">
                <div>
                  <h3 className="text-xs text-dim">Price</h3>
                  <div className="mt-2">
                    <DayChart
                      values={series.price}
                      days={history.days}
                      kind="price"
                      colour="var(--color-lime)"
                      label="Price"
                    />
                  </div>
                </div>
                <div>
                  <h3 className="text-xs text-dim">Owned by</h3>
                  <div className="mt-2">
                    <DayChart
                      values={series.own}
                      days={history.days}
                      kind="percent"
                      colour="var(--color-xg-for)"
                      label="Ownership"
                    />
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-10">
          {(starting || benched || captaincy) && (
            <section>
              <h2 className="kicker">Next match</h2>
              <dl className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                {side && (
                  <Cell
                    label="Predicted to start"
                    value={starting ? pct(starting.p) : benched ? pct(benched.p) : "No"}
                  />
                )}
                {captaincy && <Cell label="As captain" value={(captaincy.xp * 2).toFixed(1)} />}
                {captaincy && <Cell label="Haul chance" value={pct(captaincy.pHaul)} />}
                {captaincy && <Cell label="Blank chance" value={pct(captaincy.pBlank)} />}
              </dl>
              {fixture && (
                <Link href={`/lineups/${fixture.id}`} className="mt-3 inline-flex link-rule text-xs text-dim">
                  {fixture.home.team} v {fixture.away.team}: predicted lineups <span aria-hidden>→</span>
                </Link>
              )}
            </section>
          )}

          {luck && (
            <section>
              <h2 className="kicker">Chances and returns</h2>
              <p className="mt-1 text-xs text-faint">{PLAYER.luck}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                <Cell label="Goals" value={`${luck.goals} from ${luck.xg.toFixed(2)} xG`} />
                <Cell label="Assists" value={`${luck.assists} from ${luck.xa.toFixed(2)} xA`} />
                <Cell label="Points from them" value={String(luck.points)} />
                <Cell label="Chances were worth" value={luck.xPoints.toFixed(1)} />
              </dl>
              <p className="mt-3 text-sm text-dim">
                <span className={`font-mono font-bold ${luck.gap > 0 ? "text-lime" : luck.gap < 0 ? "text-flare" : "text-chalk"}`}>
                  {signed(luck.gap)} pts
                </span>{" "}
                {(() => {
                  const odds = oneIn(luck.p);
                  return odds === null
                    ? PLAYER.luckOrdinary
                    : fill(PLAYER.luckUnusual, { oneIn: odds === Infinity ? "a very long while" : odds });
                })()}
              </p>
              <Link href="/luck" className="mt-3 inline-flex link-rule text-xs text-dim">
                Everyone&apos;s luck <span aria-hidden>→</span>
              </Link>
            </section>
          )}

          <section>
            <h2 className="kicker">Against other {player.position}s</h2>
            <p className="mt-1 text-xs text-faint">{fill(PLAYER.percentiles, { position: player.position })}</p>
            <ul className="mt-3 space-y-2">
              {percentiles.map((row) => (
                <li key={row.key} className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-3" title={row.hint}>
                  <span className="truncate text-xs text-dim">{row.label}</span>
                  <span className="relative h-2.5 border border-line bg-ink">
                    <span className="absolute inset-y-0 left-0 bg-lime/80" style={{ width: `${Math.max(row.pct * 100, 1.5)}%` }} />
                  </span>
                  <span className="text-right font-mono text-xs tabular-nums">
                    {row.value}
                    <span className="ml-1 text-[0.5625rem] text-faint">{Math.round(row.pct * 100)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="kicker">Ownership</h2>
            <p className="mt-1 text-xs text-faint">{PLAYER.ownership}</p>
            <table className="mt-3 w-full border-collapse font-mono text-xs tabular-nums">
              <thead>
                <tr>
                  {["Managers", "Owned", "EO", "Captain"].map((h, i) => (
                    <th key={h} scope="col" className={`py-1.5 border-b border-line ${i ? "text-right" : "text-left"}`}>
                      <span className="kicker">{h}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-1.5 border-b border-line text-dim">Everyone</td>
                  <td className="py-1.5 border-b border-line text-right">{player.selected_by_percent.toFixed(1)}%</td>
                  <td className="py-1.5 border-b border-line text-right text-faint">—</td>
                  <td className="py-1.5 border-b border-line text-right text-faint">—</td>
                </tr>
                {bands.map((band) => (
                  <tr key={band.label}>
                    <td className="py-1.5 border-b border-line text-dim">{band.label}</td>
                    <td className="py-1.5 border-b border-line text-right">{band.owned === null ? "<1%" : `${band.owned.toFixed(0)}%`}</td>
                    <td className="py-1.5 border-b border-line text-right font-bold text-chalk">{band.eo === null ? "<1%" : `${band.eo.toFixed(0)}%`}</td>
                    <td className="py-1.5 border-b border-line text-right text-dim">{band.captain === null ? "—" : `${band.captain.toFixed(0)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className="mt-1 font-mono text-xl font-bold tabular-nums">{value}</div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line px-2.5 py-2">
      <dt className="text-[0.5625rem] text-faint">{label}</dt>
      <dd className="mt-0.5 text-sm text-chalk">{value}</dd>
    </div>
  );
}
