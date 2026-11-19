"use client";

import { usePathname } from "next/navigation";
import { ViewTransition } from "react";

/**
 * Animates the content column between pages.
 *
 * Keyed by route rather than by URL, so a navigation to a different page
 * swaps one keyed subtree for another and React runs the exit and enter as a
 * browser view transition (CSS under "Motion" in app/globals.css).
 *
 * Two kinds of navigation deliberately do not animate:
 * - search-param changes, so filtering a table never replays an entrance;
 * - moving between siblings of one dynamic route (player to player, fixture
 *   to fixture), which is browsing within a page, not changing page.
 *
 * Browsers without the View Transitions API swap pages instantly, as before.
 */
/** "/players/411" -> "/players/*"; top-level paths are their own route. */
export function routeKey(pathname: string): string {
  return pathname.replace(/^(\/[^/]+)\/.+$/, "$1/*");
}

export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <ViewTransition key={routeKey(pathname)} enter="page" exit="page" default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}
