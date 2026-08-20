import Link from "next/link";

import { shortDate, time, ukZoneLabel } from "@/lib/format";

/**
 * Footer. Carries the two things that genuinely matter: when the data was
 * last pulled, and that this is not an official Premier League product.
 */
export function Colophon({ generatedAt }: { generatedAt: string }) {
  return (
    <footer className="rule mt-24">
      <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-10">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-8">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-lg font-black tracking-[-0.05em]">HIGHTZ</span>
              <span aria-hidden className="size-1.5 bg-lime" />
            </div>
            <p className="mt-3 max-w-md text-sm text-dim leading-relaxed">
              Fantasy Premier League numbers, arranged so you can read them. No tips, no
              nudges — you make the call.
            </p>
          </div>

          <div className="flex gap-12">
            <div>
              <div className="kicker">Data</div>
              <p className="mt-2 font-mono text-xs text-dim">
                Pulled{" "}
                <time dateTime={generatedAt}>
                  {shortDate(generatedAt)} {time(generatedAt)} {ukZoneLabel(generatedAt)}
                </time>
              </p>
              <p className="mt-1 font-mono text-xs text-faint">Official FPL API</p>
            </div>
            <div>
              <div className="kicker">Pages</div>
              <ul className="mt-2 space-y-1 text-sm text-dim">
                <li><Link href="/planner" className="hover:text-lime">Planner</Link></li>
                <li><Link href="/fixtures" className="hover:text-lime">Fixtures</Link></li>
                <li><Link href="/players" className="hover:text-lime">Players</Link></li>
                <li><Link href="/compare" className="hover:text-lime">Compare</Link></li>
                <li><Link href="/teams" className="hover:text-lime">Teams</Link></li>
                <li><Link href="/price" className="hover:text-lime">Price watch</Link></li>
              </ul>
            </div>
          </div>
        </div>

        <p className="rule mt-10 pt-6 text-xs text-faint leading-relaxed max-w-3xl">
          Not affiliated with, endorsed by, or connected to the Premier League, the Football
          Association Premier League Limited, or the official Fantasy Premier League game.
          For information only — not betting, gambling, or financial advice.
        </p>
      </div>
    </footer>
  );
}
