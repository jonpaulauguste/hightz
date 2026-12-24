"use client";

import { type RefObject, useEffect, useEffectEvent } from "react";
import { flushSync } from "react-dom";

/** A mouse must travel this far before a press counts as a drag, not a click. */
const SLOP = 6;
/** A finger must rest this long first, so a swipe still scrolls the page. */
const HOLD = 280;
/** Within this distance of the window's edge, a drag scrolls the page. */
const EDGE = 96;
const SETTLE = { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };

interface Handlers {
  /** A card was picked up. Return false to refuse. */
  onLift: (id: number) => boolean;
  /** It was let go over another card, or over nothing (null). */
  onDrop: (id: number, over: number | null) => void;
}

/**
 * Lets the `[data-flip="<id>"]` cards in a container be dragged onto each other
 * with a mouse, or with a finger after a short hold.
 *
 * A copy of the card follows the pointer while the card itself stays put, so
 * nothing in the layout moves until the drop. The card under the pointer is
 * marked with `data-over`. Escape puts the card back. It adds nothing for the
 * keyboard: the caller needs another way to do the same thing.
 *
 * Inputs: the container (which must be positioned) and what to do on pick-up
 * and drop. Output: none; it listens on the container directly.
 */
export function useCardDrag(container: RefObject<HTMLElement | null>, handlers: Handlers): void {
  const lift = useEffectEvent(handlers.onLift);
  const drop = useEffectEvent(handlers.onDrop);

  useEffect(() => {
    const root = container.current;
    if (!root) return;

    let press: { id: number; card: HTMLElement; pointer: number; x: number; y: number; hold?: number } | null = null;
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    let at = { x: 0, y: 0 };
    let grip = { x: 0, y: 0 };
    let frame = 0;
    let moved = false;

    const place = () => {
      const origin = root.getBoundingClientRect();
      ghost!.style.left = `${at.x - grip.x - origin.left}px`;
      ghost!.style.top = `${at.y - grip.y - origin.top}px`;

      const under = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-flip]") ?? null;
      const next = under && root.contains(under) && under.dataset.flip !== String(press!.id) ? under : null;
      if (next === over) return;
      over?.removeAttribute("data-over");
      next?.setAttribute("data-over", "");
      over = next;
    };

    const follow = () => {
      // Not until it has moved: a card picked up near the edge should stay put.
      moved ||= Math.hypot(at.x - press!.x, at.y - press!.y) >= SLOP;
      const depth = Math.min(0, at.y - EDGE) + Math.max(0, at.y - (window.innerHeight - EDGE));
      if (moved && depth) window.scrollBy({ top: depth / 8, behavior: "instant" });
      place();
      frame = requestAnimationFrame(follow);
    };

    const start = () => {
      if (!press || ghost) return;
      if (!lift(press.id)) {
        end();
        return;
      }
      const { card, pointer } = press;
      const box = card.getBoundingClientRect();
      grip = { x: press.x - box.left, y: press.y - box.top };
      ghost = card.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("data-flip");
      ghost.setAttribute("aria-hidden", "true");
      ghost.inert = true;
      ghost.classList.add("card-ghost");
      ghost.style.width = `${box.width}px`;
      for (const el of ghost.querySelectorAll("[data-player], [data-swap]")) {
        el.removeAttribute("data-player");
        if (el.hasAttribute("data-swap")) el.remove();
      }
      root.append(ghost);
      moved = false;
      // The pointer may leave the pitch, and the card may be redrawn under it.
      root.setPointerCapture(pointer);
      follow();
    };

    /** Clears everything away, and says where the copy was if there was one. */
    const end = () => {
      if (press) clearTimeout(press.hold);
      cancelAnimationFrame(frame);
      const box = ghost?.getBoundingClientRect();
      ghost?.remove();
      over?.removeAttribute("data-over");
      press = ghost = over = null;
      return box;
    };

    const finish = (target: HTMLElement | null) => {
      const id = press!.id;
      const from = end();
      if (!from) return;
      flushSync(() => drop(id, target ? Number(target.dataset.flip) : null));

      // From where it was let go to wherever it now belongs.
      const card = root.querySelector<HTMLElement>(`[data-flip="${id}"]`);
      if (!card || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      for (const running of card.getAnimations()) running.cancel();
      const to = card.getBoundingClientRect();
      card.animate(
        [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }],
        SETTLE,
      );
    };

    const down = (event: PointerEvent) => {
      if (press || event.button !== 0 || !event.isPrimary) return;
      const card = (event.target as Element).closest<HTMLElement>("[data-flip]");
      if (!card) return;
      at = { x: event.clientX, y: event.clientY };
      press = { id: Number(card.dataset.flip), card, pointer: event.pointerId, ...at };
      if (event.pointerType !== "mouse") press.hold = window.setTimeout(start, HOLD);
    };

    const move = (event: PointerEvent) => {
      if (event.pointerId !== press?.pointer) return;
      at = { x: event.clientX, y: event.clientY };
      if (ghost || Math.hypot(at.x - press.x, at.y - press.y) < SLOP) return;
      // A finger that moves before the hold is up is scrolling.
      if (event.pointerType === "mouse") start();
      else end();
    };

    const up = (event: PointerEvent) => {
      if (event.pointerId !== press?.pointer) return;
      if (!ghost) {
        end();
        return;
      }
      place();
      // The click that follows a drag must not open the player's sheet.
      const swallow = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 50);
      finish(over);
    };

    const cancel = (event: PointerEvent) => {
      if (event.pointerId === press?.pointer) finish(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && ghost) finish(null);
    };
    // Holds the page still under a dragging finger, and keeps the browser's own
    // image drag and long-press menu out of the way.
    const still = (event: Event) => {
      if (ghost && event.cancelable) event.preventDefault();
    };
    // A page still gliding from a swipe moves the cards under the finger, and the
    // browser would take the drag back: wait for a press on a still page.
    const scrolled = () => {
      if (press && !ghost) end();
    };
    const noMenu = (event: Event) => {
      if (ghost || press?.hold) event.preventDefault();
    };
    const noImageDrag = (event: Event) => event.preventDefault();

    root.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape);
    window.addEventListener("scroll", scrolled, { passive: true });
    root.addEventListener("touchmove", still, { passive: false });
    root.addEventListener("contextmenu", noMenu);
    root.addEventListener("dragstart", noImageDrag);
    return () => {
      end();
      root.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", scrolled);
      root.removeEventListener("touchmove", still);
      root.removeEventListener("contextmenu", noMenu);
      root.removeEventListener("dragstart", noImageDrag);
    };
  }, [container]);
}
