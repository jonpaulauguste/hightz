"use client";

import { useEffect } from "react";

/**
 * Slides the lime selection between the buttons of a segmented control.
 *
 * Mounted once in the root layout. Any element marked `data-glide` whose
 * children are `button[aria-pressed]` takes part, so a control opts in with
 * one attribute and keeps its own state and markup. The click is read in the
 * capture phase, before React handles it, to note which button was pressed;
 * once React has committed, a lime block travels from the old button to the
 * new one, then hands over to the new button's own fill (whose arrival is
 * delayed in app/globals.css to meet it).
 */
export function SegmentGlide() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    function onClick(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target : null;
      const button = target?.closest<HTMLButtonElement>("[data-glide] > button");
      if (!button || button.disabled) return;

      const group = button.parentElement!;
      const from = group.querySelector<HTMLElement>(':scope > button[aria-pressed="true"]');
      if (!from || from === button) return;

      const start = from.getBoundingClientRect();

      // Two frames: the first lets React commit, the second reads the result.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const to = group.querySelector<HTMLElement>(':scope > button[aria-pressed="true"]');
          if (!to || to === from) return;
          glide(group, start, to.getBoundingClientRect());
        }),
      );
    }

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return null;
}

function glide(group: HTMLElement, start: DOMRect, end: DOMRect) {
  const origin = group.getBoundingClientRect();
  const block = document.createElement("span");
  block.className = "hz-glide";
  block.setAttribute("aria-hidden", "true");
  Object.assign(block.style, {
    left: `${end.left - origin.left}px`,
    top: `${end.top - origin.top}px`,
    width: `${end.width}px`,
    height: `${end.height}px`,
  });
  group.appendChild(block);

  const dx = start.left - end.left;
  const scale = start.width / end.width;

  // Travels for the first 60%, then holds while the button's own fill comes
  // up underneath it, then fades so the hand-over is invisible.
  const animation = block.animate(
    [
      { transform: `translateX(${dx}px) scaleX(${scale})`, offset: 0, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      { transform: "none", offset: 0.6 },
      { transform: "none", opacity: 1, offset: 0.85 },
      { transform: "none", opacity: 0 },
    ],
    { duration: 340 },
  );
  animation.onfinish = animation.oncancel = () => block.remove();
}
