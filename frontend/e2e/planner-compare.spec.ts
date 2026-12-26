import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { TEAM_ID, TEAM_NAME } from "./mocks";

/** Two versions of a plan: a Free Hit one week or the next, set side by side. */

const weekTab = (page: Page, n: number) => page.getByRole("button", { name: /^GW\s*\d+/ }).nth(n);
const freeHit = (page: Page) => page.getByRole("button", { name: "Free Hit", exact: true });
const version = (page: Page, name: "A" | "B") => page.getByRole("button", { name: new RegExp(`^Plan ${name}`) });
const comparison = (page: Page) => page.getByRole("region", { name: "Your two plans compared" });

/** Transfer the first player on the pitch who can be sold for someone. */
async function transferOne(page: Page) {
  const market = page.locator('li > button[aria-disabled="false"]');
  for (let n = 1; n < 11; n++) {
    await page.locator("[data-swap]").nth(n).click();
    if (await market.count()) return market.first().click();
    await page.keyboard.press("Escape");
  }
  throw new Error("nobody can be sold");
}

test("plays a Free Hit in two different weeks and compares them", async ({ page }) => {
  await page.addInitScript((id) => window.localStorage.setItem("hightz.teamId", JSON.stringify(id)), TEAM_ID);
  await page.goto("/planner");
  await expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();

  await weekTab(page, 1).click();
  await freeHit(page).click();
  await transferOne(page);
  await expect(page.getByRole("status")).toContainText("is in for");

  await page.getByRole("button", { name: "Try a second version" }).click();
  await expect(version(page, "B")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Reset GW/ }).click();
  await weekTab(page, 2).click();
  await freeHit(page).click();
  await expect(version(page, "A")).toContainText(/Free Hit GW\d+/);
  const [a, b] = [await version(page, "A").textContent(), await version(page, "B").textContent()];
  expect(a!.slice(6)).not.toBe(b!.slice(6));

  // Each version keeps its own weeks, across a switch and a reload.
  await version(page, "A").click();
  await expect(page.getByRole("button", { name: "Undo this transfer" })).toHaveCount(0);
  await weekTab(page, 1).click();
  await expect(page.getByRole("button", { name: "Undo this transfer" })).toHaveCount(1);
  await page.reload();
  await expect(version(page, "A")).toHaveText(a!);
  await expect(version(page, "B")).toHaveText(b!);

  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(comparison(page).getByRole("status")).toContainText(/points ahead|Nothing between them/);
  await expect(comparison(page).locator("details[open]")).toHaveCount(2);
  await expect(comparison(page).getByText("Free Hit", { exact: true })).toHaveCount(2);

  // Narrowed to one gameweek, only that one is judged.
  await comparison(page).getByLabel("Last gameweek compared").selectOption("0");
  await expect(comparison(page).getByRole("status")).toContainText("Nothing between them in Gameweek");
  await comparison(page).getByLabel("Last gameweek compared").selectOption("2");

  const { violations } = await new AxeBuilder({ page })
    .include("main")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Keep only plan A" }).click();
  await expect(page.getByRole("button", { name: "Try a second version" })).toBeVisible();
  await expect(comparison(page)).toHaveCount(0);
});
