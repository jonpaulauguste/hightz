import AxeBuilder from "@axe-core/playwright";

import { dynamicRoutes } from "./dynamic";
import { expect, test } from "./fixtures";
import { ROUTES } from "./routes";

/**
 * WCAG 2.1 AA, checked by axe on every page. A violation fails the test and
 * prints the rule, the elements and why, so the fix is obvious from CI.
 */
async function audit(page: import("@playwright/test").Page, route: string) {
  await page.goto(route);
  // Let entrances finish: a half-faded row is measured at its mid-fade colour.
  await page.waitForTimeout(800);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const report = violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n` +
      v.nodes
        .slice(0, 5)
        .map((n) => `    ${n.target.join(" ")} — ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`)
        .join("\n"),
  );
  expect(report, `accessibility violations on ${route}`).toEqual([]);
}

for (const route of ROUTES) {
  test(`a11y ${route}`, async ({ page }) => {
    await audit(page, route);
  });
}

test("a11y dynamic routes", async ({ page }) => {
  for (const route of await dynamicRoutes(page)) await audit(page, route);
});
