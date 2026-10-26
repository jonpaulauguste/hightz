"use client";

import { useEffect, useState } from "react";

/** Longer than the capped stagger plus one entrance (globals.css, .hz-arrive). */
const WINDOW = 800;

/**
 * True while a component is first being seen, then false for good.
 *
 * Gates the row entrance so it plays when a table lands and never again:
 * rows that mount later — a search narrowing, "show more" — are a response
 * to the reader's own input and should be there the moment they ask.
 */
export function useArrival(): boolean {
  const [arriving, setArriving] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setArriving(false), WINDOW);
    return () => clearTimeout(timer);
  }, []);

  return arriving;
}
