"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { CountdownChip, type Deadline } from "./countdown";

const NAV = [
  { href: "/scout", label: "Scout" },
  { href: "/luck", label: "Luck" },
  { href: "/planner", label: "Planner" },
  { href: "/squad", label: "Squad" },
  { href: "/leagues", label: "Leagues" },
  { href: "/fixtures", label: "Fixtures" },
  { href: "/players", label: "Players" },
  { href: "/leaders", label: "Leaders" },
  { href: "/compare", label: "Compare" },
  { href: "/explore", label: "Explore" },
  { href: "/teams", label: "Teams" },
  { href: "/price", label: "Price" },
  { href: "/news", label: "News" },
  { href: "/account", label: "Account" },
];

export function Masthead({ gameweeks }: { gameweeks: Deadline[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 bg-ink/95 backdrop-blur-none border-b border-line">
      <div className="mx-auto max-w-[1600px] px-4 sm:px-6">
        <div className="flex h-14 items-center justify-between gap-4">
          <div className="flex items-center gap-8">
            <Link href="/" className="group flex items-baseline gap-2" onClick={() => setOpen(false)}>
              <span className="font-display text-xl font-black tracking-[-0.05em] text-chalk group-hover:text-lime transition-colors">
                HIGHTZ
              </span>
              {/* A single lime square instead of a logo. It reads as a
                  scoreboard pixel and costs nothing to render. */}
              <span aria-hidden className="size-1.5 bg-lime" />
            </Link>

            <nav className="hidden md:flex items-center gap-6" aria-label="Main">
              {NAV.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`text-sm font-medium tracking-tight transition-colors ${
                      active ? "text-lime" : "text-dim hover:text-chalk"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {gameweeks.length > 0 && <CountdownChip gameweeks={gameweeks} />}
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label="Toggle navigation"
              className="md:hidden p-2 -mr-2 text-dim hover:text-chalk"
            >
              <span className="block w-5 border-t border-current" />
              <span className="block w-5 border-t border-current mt-1.5" />
            </button>
          </div>
        </div>
      </div>

      {open && (
        <nav className="md:hidden border-t border-line" aria-label="Main">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className="block px-4 py-3 text-sm border-b border-line text-dim hover:text-lime hover:bg-ink-raised"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
