import { expect, test } from "./fixtures";
import players from "../data/players.json";
import scout from "../data/scout.json";

/** The price filters start wide open: nobody is hidden for being expensive. */
test("the Scout's price slider starts at or above its dearest player", async ({ page }) => {
  await page.goto("/scout");
  const dearest = Math.max(...scout.players.map((p) => p.price));
  const value = Number(await page.getByRole("slider").inputValue());
  expect(value).toBeGreaterThanOrEqual(dearest);
});

test("the planner lists its dearest player before any filter is touched", async ({ page }) => {
  await page.goto("/planner");
  const [dearest] = [...players].sort((a, b) => b.price - a.price);
  await page.getByRole("searchbox", { name: "Search players" }).fill(dearest.web_name);
  await expect(page.getByText(dearest.web_name, { exact: true }).first()).toBeVisible();
});

test("the News filters stay inside the screen", async ({ page }) => {
  await page.goto("/news");
  const last = page.getByRole("button", { name: "Transfer" });
  await last.scrollIntoViewIfNeeded();
  const box = await last.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
