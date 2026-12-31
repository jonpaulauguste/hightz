import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { TEAM_ID, TEAM_NAME } from "./mocks";

const names = (page: Page) => page.locator("tbody th a").allTextContents();
const row = (page: Page, name: string) => page.locator("tbody tr").filter({ hasText: name });

test("the predictions open on whoever is closest to a change, with a status each", async ({ page }) => {
  await page.goto("/price");
  await expect(row(page, "Riser")).toContainText("Very likely to rise");
  await expect(row(page, "Riser")).toContainText("+171.5%");
  await expect(row(page, "Riser")).toContainText("+176.4%");
  await expect(row(page, "Edgár")).toContainText("Likely to rise");
  await expect(row(page, "Slider")).toContainText("Likely to drop");
  await expect(row(page, "Faller")).toContainText("Very likely to drop");
  await expect(row(page, "Steady")).toContainText("Unlikely to change");
  await expect(row(page, "Shut")).toContainText("Unlocks in 3 days");
  await expect(row(page, "Newboy")).toContainText("Calibrating");
  // Departed has left the league, so FPL does not list him and neither do we.
  expect((await names(page)).slice(0, 4)).toEqual(["Riser", "Faller", "Slider", "Edgár"]);
  await expect(page.getByText("Departed")).toHaveCount(0);
});

test("the countdown ticks towards the next change", async ({ page }) => {
  await page.goto("/price");
  const timer = page.getByRole("main").getByRole("timer").locator(".sr-only");
  await expect(timer).toHaveText(/^\d\d:\d\d:\d\d$/);
  const first = await timer.textContent();
  await expect(timer).not.toHaveText(first!);
});

test("search, filters, sorting and reset", async ({ page }) => {
  await page.goto("/price");
  await expect(row(page, "Riser")).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search players" });
  await search.fill("edgar");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await search.fill("");

  await page.getByLabel("Direction").selectOption("drop");
  expect(await names(page)).toEqual(["Faller", "Slider"]);
  await page.getByLabel("Direction").selectOption("locked");
  expect(await names(page)).toEqual(["Shut"]);

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(7);
  await page.getByRole("button", { name: "Progress" }).click();
  expect((await names(page))[0]).toBe("Riser");
  await page.getByRole("button", { name: "Progress" }).click();
  expect((await names(page))[0]).toBe("Faller");
});

test("a connected team shows what was paid and what a sale would give", async ({ page }) => {
  await page.goto("/price");
  await expect(page.getByRole("button", { name: "You paid" })).toHaveCount(0);
  await page.getByLabel("FPL team ID").fill(TEAM_ID);
  await page.getByRole("button", { name: "Add team" }).click();
  await expect(page.getByText(`${TEAM_NAME}, as it stood at the Gameweek 10 deadline.`)).toBeVisible();
  // Bought at 7.7, now 8.0: half the rise, rounded down.
  await expect(row(page, "Riser").locator("td").nth(5)).toHaveText("£7.7m");
  await expect(row(page, "Riser").locator("td").nth(6)).toHaveText("£7.8m");

  await page.getByLabel("Players", { exact: true }).selectOption("mine");
  expect(await names(page)).toEqual(["Riser", "Steady"]);
});

test("recent changes list the newest first and split by direction", async ({ page }) => {
  await page.goto("/price/changes");
  await expect(row(page, "Riser")).toContainText("+£0.1m");
  expect(await names(page)).toEqual(["Riser", "Faller"]);
  await page.getByLabel("Direction").selectOption("drop");
  expect(await names(page)).toEqual(["Faller"]);
});

test("with FPL down the page says so and keeps its figures", async ({ page }) => {
  await page.route("**/api/prices", (route) => route.fulfill({ status: 503, json: { error: "down" } }));
  await page.goto("/price");
  await expect(page.getByText(/FPL is not answering|Prices have changed since these figures/)).toBeVisible();
});

for (const route of ["/price", "/price/changes", "/price/transfers"]) {
  test(`${route} never scrolls sideways`, async ({ page }) => {
    await page.goto(route);
    const [content, screen] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.clientWidth,
    ]);
    expect(content).toBeLessThanOrEqual(screen);
  });
}
