import type { Page } from "@playwright/test";

/**
 * One real address for each dynamic route, read off the pages that link to
 * them. Player and fixture ids change every season and every gameweek, so
 * hard-coding one would rot.
 */
export async function dynamicRoutes(page: Page): Promise<string[]> {
  const first = async (from: string, prefix: string) => {
    await page.goto(from);
    const href = await page
      .locator(`main a[href^="${prefix}"]`)
      .first()
      .getAttribute("href");
    if (!href) throw new Error(`No ${prefix} link on ${from}`);
    return href;
  };
  return [await first("/captain", "/players/"), await first("/lineups", "/lineups/")];
}
