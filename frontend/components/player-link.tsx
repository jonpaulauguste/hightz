"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

/**
 * A player's name, linking to his page.
 *
 * Prefetches on intent, not on sight: the pattern from the Next.js docs
 * ("prefetch only on hover"). A club's squad or the luck table puts dozens of
 * names on screen, and prefetching every one as it scrolled into view would
 * fetch dozens of pages nobody opens. Hover, focus or a touch starts the fetch
 * a beat before the click lands, so the page still arrives near-instantly.
 */
export function PlayerLink({
  id,
  children,
  className = "",
  plain = false,
  title,
}: {
  id: number;
  children: ReactNode;
  className?: string;
  /** Skip the hover underline, for links wrapping more than a name. */
  plain?: boolean;
  title?: string;
}) {
  const [intent, setIntent] = useState(false);
  const arm = () => setIntent(true);

  return (
    <Link
      href={`/players/${id}`}
      prefetch={intent ? null : false}
      onMouseEnter={arm}
      onFocus={arm}
      onTouchStart={arm}
      title={title}
      className={`${plain ? "" : "decoration-lime/70 underline-offset-4 hover:underline "}${className}`}
    >
      {children}
    </Link>
  );
}
