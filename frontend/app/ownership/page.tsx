import type { Metadata } from "next";

import { OwnershipBoard } from "@/components/ownership";
import { PageMethod, PageHeader } from "@/components/page-header";
import { fill, PAGES } from "@/content/copy";
import { buildTicker, getEo, getFixtures, getNextGameweek, getPlayers, getTeams } from "@/lib/data";
import { chanceNow, type FixtureDifficulty, marginOfError, projectBand } from "@/lib/eo";
import type { EoPlayerInfo } from "@/lib/types";
import { OWNERSHIP_VIEWS, ViewTabs } from "@/components/view-tabs";

export const metadata: Metadata = {
  title: PAGES.ownership.title,
  description: PAGES.ownership.description,
};

export default function OwnershipPage() {
  const sampled = getEo();
  const players = getPlayers();
  const next = getNextGameweek()?.id ?? null;

  // Between deadlines, project next gameweek's EO from this week's choices
  // and today's injury news. Done here, at build, so the browser gets numbers.
  const chances = new Map(players.map((p) => [p.id, chanceNow(p.status, p.chance_of_playing_next_round)]));
  const positions = new Map(players.map((p) => [p.id, p.position]));
  const ticker = buildTicker(getFixtures(), getTeams(), next !== null ? [sampled.gameweek, next] : []);
  const difficulty = (gameweek: number): FixtureDifficulty =>
    new Map(
      players.map((p) => {
        const cells = ticker.get(p.team)?.get(gameweek) ?? [];
        return [p.id, cells.length ? cells.reduce((sum, c) => sum + c.difficulty, 0) / cells.length : null];
      }),
    );
  const eo =
    next !== null && next > sampled.gameweek
      ? {
          ...sampled,
          bands: sampled.bands.map((band) =>
            projectBand(band, chances, positions, { then: difficulty(sampled.gameweek), next: difficulty(next) }),
          ),
        }
      : sampled;

  // Only what the page shows of each player — not the whole player file. All
  // players, not just those the bands own: your own team can hold anyone.
  const info: EoPlayerInfo[] = players.map((player) => ({
      id: player.id,
      name: player.web_name,
      team: player.team,
      teamCode: player.team_code,
      position: player.position,
      price: player.price,
      code: player.code,
    }));

  const smallest = Math.min(...eo.bands.map((band) => band.sampled));

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10 sm:py-14">
      <PageHeader copy={PAGES.ownership} values={{ gameweek: eo.gameweek }} />
      <ViewTabs tabs={OWNERSHIP_VIEWS} active="/ownership" />
      <OwnershipBoard eo={eo} players={info} nextGameweek={next} />
      <PageMethod note={PAGES.ownership.note}>
        {fill(PAGES.ownership.footnote, {
          sampled: smallest.toLocaleString("en-GB"),
          margin: marginOfError(smallest).toFixed(1),
        })}
      </PageMethod>
    </div>
  );
}
