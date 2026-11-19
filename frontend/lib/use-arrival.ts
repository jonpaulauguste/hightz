"use client";

import { useEffect, useState } from "react";

/** Longer than the capped stagger plus one entrance (globals.css, .hz-arrive). */
const WINDOW = 800;

/** Tables that have already made their entrance during this visit. */
const seen = new Set<string>();

/**
 * True while a table is first being seen, then false for good.
 *
 * Gates the row entrance so it plays when a table lands and never again:
 * rows that mount later — a search narrowing, "show more" — are a response
 * to the reader's own input and should be there the moment they ask. Coming
 * back to the same page later in the visit does not replay it either; the
 * page transition is entrance enough.
 */
export function useArrival(key: string): boolean {
  const [arriving, setArriving] = useState(() => !seen.has(key));

  useEffect(() => {
    if (!arriving) return;
    seen.add(key);
    const timer = setTimeout(() => setArriving(false), WINDOW);
    return () => clearTimeout(timer);
  }, [arriving, key]);

  return arriving;
}
