"use client";

import Link from "next/link";

/**
 * A page that throws while rendering lands here instead of a blank screen.
 * The sidebar and the rest of the site keep working; only this page resets.
 */
export default function PageError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    // data-error-boundary: browser tests fail any page that lands here, since
    // a caught error leaves no uncaught exception for them to see.
    <div data-error-boundary className="mx-auto max-w-[1600px] px-4 sm:px-6 py-16 sm:py-24">
      <div className="kicker">Error</div>
      <h1 className="mt-4 font-display text-[clamp(2rem,5vw,3.5rem)] font-black tracking-[-0.04em] leading-[0.95]">
        VAR is checking.
      </h1>
      <p className="mt-4 text-dim">This page hit a problem. Trying again usually fixes it.</p>
      <p className="mt-8 flex gap-6 text-sm">
        <button type="button" onClick={reset} className="link-rule">
          Try again
        </button>
        <Link href="/" className="link-rule">
          Home
        </Link>
      </p>
    </div>
  );
}
