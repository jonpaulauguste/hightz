"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

/**
 * Fades each new page in after an in-app navigation.
 *
 * The old page is replaced at once and the new one fades up from 30% opacity
 * and 4px below its place, over 180ms. That is the whole transition: one
 * short movement, never two pages on screen at the same time.
 *
 * This replaced a browser View Transition, which photographs the old page,
 * holds the screen still while the new one renders, then animates the two
 * photographs. Every version of that looked wrong somewhere: a cross-fade laid
 * one page's text over the other's, a fade-out-then-in blinked to an empty
 * screen, a scrolled page went blank for a frame, and the footer, outside the
 * photograph, jumped on its own. Animating only the new page, after React has
 * put it on screen, has none of those failure modes and works in every
 * browser.
 *
 * Wraps the whole content column (page and footer), so nothing moves
 * separately. Keyed by route rather than URL: filtering a table (search
 * params) or moving between siblings of a dynamic route (player to player)
 * swaps content without replaying the entrance. The first page a visitor
 * loads is not animated; it should simply be there.
 */

/** "/players/411" -> "/players/*"; top-level paths are their own route. */
export function routeKey(pathname: string): string {
  return pathname.replace(/^(\/[^/]+)\/.+$/, "$1/*");
}

export const PAGE_ENTER_MS = 180;

/** The route the last page was shown for, so only a change of route animates. */
let shownRoute: string | null = null;

export function PageTransition({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const route = routeKey(usePathname());
  return (
    <Page key={route} route={route} className={className}>
      {children}
    </Page>
  );
}

function Page({
  route,
  className,
  children,
}: {
  route: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // A layout effect runs after React has put the new page in the DOM and
  // before the browser paints it, so the first frame anyone sees is the first
  // frame of the fade. Comparing routes (rather than "is this the first
  // render") also keeps React's development double-mount from animating the
  // first page.
  useLayoutEffect(() => {
    const previous = shownRoute;
    shownRoute = route;
    const element = ref.current;
    if (previous === null || previous === route || !element) return;

    // Starts at 30%, not 0: the first frame or two of any animation sit at
    // its starting value, and at 0 those frames are an empty screen between
    // two pages, which reads as a blink.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animation = element.animate(
      reduced
        ? [{ opacity: 0.3 }, { opacity: 1 }]
        : [
            { opacity: 0.3, transform: "translateY(4px)" },
            { opacity: 1, transform: "none" },
          ],
      // No fill: once finished the element carries no leftover transform or
      // opacity, so nothing inside it is affected after the fade.
      { duration: reduced ? 120 : PAGE_ENTER_MS, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
    );
    return () => animation.cancel();
  }, [route]);

  return (
    <div ref={ref} data-page className={className}>
      {children}
    </div>
  );
}
