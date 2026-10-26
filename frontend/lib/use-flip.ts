"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";

const DURATION = 380;
const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const FLIP_ID = "flip";

/**
 * Moves reordered items to their new place instead of letting them jump.
 *
 * FLIP: after each commit, every `[data-flip="<id>"]` element inside the
 * container has its position recorded. When `trigger` changes, each item is
 * measured again, offset back to where it was, and animated home. Offsets are
 * taken relative to the container, so scrolling between renders does not read
 * as movement.
 *
 * Only transform is animated, so the table never reflows mid-flight. Items
 * that are new, or far off screen, simply appear.
 *
 * Inputs: the container ref and a value that changes when an order changes
 * (a sort key, a squad signature). Output: none; it animates the DOM directly.
 */
export function useFlip(container: RefObject<HTMLElement | null>, trigger: unknown): void {
  const positions = useRef(new Map<string, { x: number; y: number }>());
  const lastTrigger = useRef(trigger);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;

    const items = root.querySelectorAll<HTMLElement>("[data-flip]");
    const changed = !Object.is(lastTrigger.current, trigger);

    // A reorder that lands mid-flight starts from where each item is drawn
    // now: the previous positions were recorded before it, and stopping the
    // old animation means the new layout is measured without its offset.
    if (changed) {
      for (const item of items) {
        for (const running of item.getAnimations()) {
          if (running.id === FLIP_ID) running.cancel();
        }
      }
    }

    const origin = root.getBoundingClientRect();
    const next = new Map<string, { x: number; y: number }>();

    for (const item of items) {
      const rect = item.getBoundingClientRect();
      next.set(item.dataset.flip!, { x: rect.left - origin.left, y: rect.top - origin.top });
    }

    lastTrigger.current = trigger;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (changed && !reduced) {
      const viewport = window.innerHeight;

      for (const item of items) {
        const before = positions.current.get(item.dataset.flip!);
        const after = next.get(item.dataset.flip!);
        if (!before || !after) continue;

        const dx = before.x - after.x;
        const dy = before.y - after.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;

        // Skip anything that starts and ends off screen: it costs a frame and
        // nobody sees it.
        const top = origin.top + after.y;
        if ((top < -200 || top > viewport + 200) && (top + dy < -200 || top + dy > viewport + 200)) {
          continue;
        }

        item.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
          { duration: DURATION, easing: EASE, id: FLIP_ID },
        );
      }
    }

    positions.current = next;
  });
}
