"use client";

import { usePathname } from "next/navigation";
import { ViewTransition } from "react";

/**
 * Animates the content column between pages.
 *
 * Keyed by pathname, so a navigation swaps one keyed subtree for another and
 * React runs the exit and enter as a browser view transition (CSS under
 * "Motion" in app/globals.css). Search-param changes keep the same pathname,
 * so filtering a table never replays a page entrance.
 *
 * Browsers without the View Transitions API swap pages instantly, as before.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <ViewTransition key={pathname} enter="page" exit="page" default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}
