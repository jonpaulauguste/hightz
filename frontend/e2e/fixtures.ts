import { test as base, expect } from "@playwright/test";

import * as mocks from "./mocks";

/**
 * Every test gets a page that is offline and strict, with the pointer
 * resting over the page content rather than on the sidebar:
 * - /api/* answers from e2e/mocks.ts (anything unmocked gets a 503, which the
 *   pages are built to survive);
 * - the Premier League image host is blocked;
 * - any uncaught exception or console error fails the test, except the
 *   resource failures caused by the two rules above.
 */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        if (/Failed to load resource|ERR_FAILED|ERR_BLOCKED/.test(message.text())) return;
        errors.push(`console: ${message.text()}`);
      });

      // The pointer starts at (0, 0), which on desktop is on the sidebar's
      // icon rail: resting there opens the sidebar over the page (by design,
      // like the Claude app), covering whatever a test clicks next. Start it
      // over the page content instead, where a reader's pointer would be.
      await page.mouse.move(700, 450);

      await page.route(/resources\.premierleague\.com/, (route) => route.abort());
      await page.route("**/api/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        const body =
          path === "/api/now"
            ? mocks.now
            : path === "/api/prices"
              ? mocks.prices()
            : /^\/api\/entry\/\d+\/purchases$/.test(path)
              ? mocks.bought
            : /^\/api\/entry\/\d+\/live\/\d+$/.test(path)
              ? mocks.entryLive
              : /^\/api\/entry\/\d+$/.test(path)
                ? mocks.entry
                : /^\/api\/league\/\d+\/live\/\d+$/.test(path)
                  ? mocks.leagueLive
                  : /^\/api\/h2h\/\d+\/live\/\d+$/.test(path)
                    ? mocks.h2hLive
                  : /^\/api\/picks\/\d+\/\d+$/.test(path)
                    ? mocks.picks
                    : null;
        return body
          ? route.fulfill({ json: body })
          : route.fulfill({ status: 503, json: { error: "Not mocked in tests." } });
      });

      await use(errors);

      // An error caught by app/error.tsx raises nothing uncaught: the page
      // just quietly becomes the error page. Treat that as a failure too.
      if (!page.isClosed() && (await page.locator("[data-error-boundary]").count()) > 0) {
        errors.push(`error boundary shown on ${page.url()}`);
      }
      expect(errors, "runtime errors on the page").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
