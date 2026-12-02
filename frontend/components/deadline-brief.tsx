import Link from "next/link";

import { BriefTeam, BriefTeamLink } from "@/components/brief-team";
import { PlayerLink } from "@/components/player-link";
import { pct } from "@/lib/match";
import { buildFeed, newsLabel, newsTone, type NewsKind } from "@/lib/news";
import type { Captain, Gameweek, Player, Scout } from "@/lib/types";

/** News worth a manager's attention before a deadline. */
const URGENT: NewsKind[] = ["injury", "suspension", "doubt"];

/**
 * What to decide before the deadline, in four tiles: who to captain, who to
 * buy, who is hurt, and how your own team is doing. Each tile is the top of
 * a page, one tap from the rest of it.
 */
export function DeadlineBrief({
  captain,
  scout,
  players,
  gameweeks,
}: {
  captain: Captain;
  scout: Scout;
  players: Player[];
  gameweeks: Gameweek[];
}) {
  const armband = captain.options[0];
  const buys = [...scout.players].sort((a, b) => b.xp - a.xp).slice(0, 3);
  const flags = buildFeed(players)
    .filter((item) => URGENT.includes(item.kind))
    .slice(0, 3);

  return (
    <section aria-label="Before the deadline" className="mx-auto max-w-[1600px] px-4 sm:px-6 pb-10">
      <div className="grid gap-px overflow-hidden rounded-lg bg-line border border-line sm:grid-cols-2 xl:grid-cols-4">
        <Tile title="Captain" href="/captain" label="All options">
          {armband ? (
            <div className="mt-3">
              <PlayerLink id={armband.id} className="font-display text-2xl font-black tracking-[-0.03em]">
                {armband.name}
              </PlayerLink>
              <p className="mt-1 font-mono text-xs text-faint tabular-nums">
                {armband.xp.toFixed(1)} xPts · hauls {pct(armband.pHaul)}
              </p>
            </div>
          ) : (
            <Empty />
          )}
        </Tile>

        <Tile title={`Buy · next ${scout.horizon}`} href="/scout" label="The Scout">
          {buys.length > 0 ? (
            <ol className="mt-3 space-y-1.5">
              {buys.map((pick) => (
                <li key={pick.id} className="flex items-baseline justify-between gap-3">
                  <PlayerLink id={pick.id} className="font-display font-semibold tracking-tight truncate">
                    {pick.name}
                  </PlayerLink>
                  <span className="font-mono text-xs text-faint tabular-nums shrink-0">
                    {pick.team} · {pick.xp.toFixed(1)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <Empty />
          )}
        </Tile>

        <Tile title="Flags" href="/news" label="All news">
          {flags.length > 0 ? (
            <ul className="mt-3 space-y-1.5">
              {flags.map((item) => (
                <li key={item.player.id} className="flex items-baseline justify-between gap-3">
                  <PlayerLink id={item.player.id} className="font-display font-semibold tracking-tight truncate">
                    {item.player.web_name}
                  </PlayerLink>
                  <span className={`font-mono text-xs shrink-0 ${newsTone(item.kind)}`}>
                    {newsLabel(item.kind)}
                    {item.chance !== null && ` · ${item.chance}%`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-dim">Nobody new on the treatment table.</p>
          )}
        </Tile>

        <div className="bg-ink p-5">
          <BriefTeamLink />
          <BriefTeam gameweeks={gameweeks} />
        </div>
      </div>
    </section>
  );
}

function Tile({
  title,
  href,
  label,
  children,
}: {
  title: string;
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-ink p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="kicker">{title}</h2>
        <Link href={href} className="font-mono text-[0.625rem] text-faint hover:text-lime transition-colors">
          {label} <span aria-hidden>→</span>
        </Link>
      </div>
      {children}
    </div>
  );
}

function Empty() {
  return <p className="mt-3 text-sm text-dim">Back once the next gameweek is set.</p>;
}
