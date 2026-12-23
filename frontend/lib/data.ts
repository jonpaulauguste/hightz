/**
 * Build-time data access.
 *
 * Every read here happens on the server during the build, so shipped pages are
 * static HTML with no client-side fetching and no runtime dependency on the FPL
 * API. Freshness comes from the scheduled pipeline, and the manifest records
 * exactly when — so the UI can state it rather than imply the numbers are live.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { lastSeasonWeight } from "./blend";
import { chanceNow, type EoBandSummary, type FixtureDifficulty, projectBand } from "./eo";
import { banOutlook, type Outlook, recentHours } from "./transfer-outlook";
import type {
  Captain,
  Eo,
  Lineups,
  PlayerGameweek,
  PlayerLuck,
  PriceHistory,
  TeamForm,
  Fixture,
  Gameweek,
  Luck,
  Manifest,
  Player,
  PriceWatch,
  Rules,
  Scout,
  Team,
  TickerCell,
  CleanSheets,
} from "./types";

const DATA_DIR = join(process.cwd(), "data");

/*
 * Parsed once per server process. A player page rendered on demand used to
 * re-read and re-parse several megabytes (player_gameweeks alone is 4.6MB)
 * for every call, and some files twice. The files only change with a
 * deploy, so one parse per process is always current.
 *
 * Callers must not mutate what they get back; copy before sorting in place.
 */
const cache = new Map<string, unknown>();

function read<T>(name: string): T {
  if (!cache.has(name)) {
    cache.set(name, JSON.parse(readFileSync(join(DATA_DIR, `${name}.json`), "utf-8")));
  }
  return cache.get(name) as T;
}

/**
 * Players, each carrying how much last season still counts (`last_weight`),
 * from the season clock. Every chart and rate reads the same figure, so none
 * of them can keep leaning on last season after the others have stopped.
 */
let players: Player[] | null = null;
export function getPlayers(): Player[] {
  if (players === null) {
    const weight = lastSeasonWeight(gameweeksPlayed());
    players = read<Player[]>("players").map((player) => ({ ...player, last_weight: weight }));
  }
  return players;
}
export const getTeams = (): Team[] => read<Team[]>("teams");
export const getFixtures = (): Fixture[] => read<Fixture[]>("fixtures");
export const getGameweeks = (): Gameweek[] => read<Gameweek[]>("gameweeks");
export const getManifest = (): Manifest => read<Manifest>("manifest");
export const getPriceWatch = (): PriceWatch => read<PriceWatch>("price_watch");
export const getRules = (): Rules => read<Rules>("rules");
export const getScout = (): Scout => read<Scout>("scout");

/** Optional: written by the Scout's export, so absent until that has run once. */
export function getCleanSheets(): CleanSheets {
  const path = join(DATA_DIR, "clean_sheets.json");
  return existsSync(path) ? read<CleanSheets>("clean_sheets") : { generated_at: "", teams: {} };
}
export const getLuck = (): Luck => read<Luck>("luck");
export const getCaptain = (): Captain => read<Captain>("captain");
export const getEo = (): Eo => read<Eo>("eo");
export const getLineups = (): Lineups => read<Lineups>("lineups");
export const getTeamForm = (): TeamForm => read<TeamForm>("team_form");
export const getPlayerGameweeks = (): PlayerGameweek[] => read<PlayerGameweek[]>("player_gameweeks");
export const getPriceHistory = (): PriceHistory => read<PriceHistory>("price_history");
export const getPlayerLuck = (): Record<string, PlayerLuck> => read<Record<string, PlayerLuck>>("player_luck");

/** Finished gameweeks this season — 0 before a ball is kicked. */
export function gameweeksPlayed(): number {
  return getGameweeks().filter((gw) => gw.finished === 1).length;
}

/** The gameweek whose deadline is next, or null once the season has ended. */
export function getNextGameweek(): Gameweek | null {
  return getGameweeks().find((gw) => gw.is_next === 1) ?? null;
}

/**
 * Gameweeks every projection covers: fifteen from the next one
 * (PROJECTION_GAMEWEEKS in scripts/export_data.py). A player's `proj[i]` is
 * for the i-th of these. Five was too short to plan a Wildcard or a run of
 * fixtures.
 */
export const HORIZON = 15;

export function getHorizon(): Gameweek[] {
  const next = getNextGameweek();
  return getGameweeks()
    .filter((gw) => (next ? gw.id >= next.id : gw.finished === 0))
    .slice(0, HORIZON);
}

/** Recent minutes and players a booking from a ban, for suggested transfers. */
export function getTransferOutlook(): Outlook {
  const rows = getPlayerGameweeks();
  const horizon = getHorizon().map((gw) => gw.id);
  return { hours: recentHours(rows), bans: banOutlook(getPlayers(), rows, getFixtures(), horizon) };
}

/** Fixtures in one gameweek, earliest kickoff first. */
export function getFixturesForGameweek(event: number): Fixture[] {
  return getFixtures()
    .filter((f) => f.event === event)
    .sort((a, b) => (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? ""));
}

/**
 * Build the teams x gameweeks grid the ticker renders.
 *
 * A team can have zero fixtures in a gameweek (a blank) or two (a double), so
 * every cell holds an array. Assuming exactly one fixture per team per gameweek
 * is the single most common way a fixture ticker goes wrong.
 */
export function buildTicker(
  fixtures: Fixture[],
  teams: Team[],
  gameweeks: number[],
): Map<string, Map<number, TickerCell[]>> {
  const grid = new Map<string, Map<number, TickerCell[]>>();
  for (const team of teams) {
    grid.set(team.short_name, new Map(gameweeks.map((gw) => [gw, []])));
  }

  for (const fixture of fixtures) {
    if (fixture.event === null || !gameweeks.includes(fixture.event)) continue;

    grid
      .get(fixture.home)
      ?.get(fixture.event)
      ?.push({ opponent: fixture.away, isHome: true, difficulty: fixture.team_h_difficulty });

    grid
      .get(fixture.away)
      ?.get(fixture.event)
      ?.push({ opponent: fixture.home, isHome: false, difficulty: fixture.team_a_difficulty });
  }

  return grid;
}

/**
 * Mean difficulty across a run of gameweeks, for ranking the ticker.
 *
 * Blanks score 5: a gameweek with no fixture is the worst outcome for an FPL
 * manager, not a neutral one. Doubles average their two fixtures, which
 * understates their value slightly but keeps the scale comparable.
 */
export function runDifficulty(
  row: Map<number, TickerCell[]> | undefined,
  gameweeks: number[],
): number {
  if (!row) return 5;

  const scores = gameweeks.map((gw) => {
    const cells = row.get(gw) ?? [];
    if (cells.length === 0) return 5;
    return cells.reduce((sum, c) => sum + c.difficulty, 0) / cells.length;
  });

  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

/**
 * Effective ownership per rank band, carried forward to the next gameweek.
 *
 * Between deadlines, next gameweek's EO is projected from the sampled week's
 * choices and today's injury news (projectBand). Done at build, so the browser
 * gets numbers rather than the inputs.
 */
export function getProjectedEo(): Eo {
  const sampled = getEo();
  const players = getPlayers();
  const next = getNextGameweek()?.id ?? null;
  if (next === null || next <= sampled.gameweek) return sampled;

  const chances = new Map(players.map((p) => [p.id, chanceNow(p.status, p.chance_of_playing_next_round)]));
  const positions = new Map(players.map((p) => [p.id, p.position]));
  const ticker = buildTicker(getFixtures(), getTeams(), [sampled.gameweek, next]);
  const difficulty = (gameweek: number): FixtureDifficulty =>
    new Map(
      players.map((p) => {
        const cells = ticker.get(p.team)?.get(gameweek) ?? [];
        return [p.id, cells.length ? cells.reduce((sum, c) => sum + c.difficulty, 0) / cells.length : null];
      }),
    );
  return {
    ...sampled,
    bands: sampled.bands.map((band) =>
      projectBand(band, chances, positions, { then: difficulty(sampled.gameweek), next: difficulty(next) }),
    ),
  };
}

/** Just each band's range and next gameweek's EO by player: small enough to send to the browser. */
export function getEoBands(): EoBandSummary[] {
  return getProjectedEo().bands.map((band) => ({
    key: band.key,
    label: band.label,
    first: band.first,
    last: band.last,
    eo: Object.fromEntries(band.players.map((p) => [p.id, Math.round((p.projected ?? p.eo) * 10) / 10])),
  }));
}
