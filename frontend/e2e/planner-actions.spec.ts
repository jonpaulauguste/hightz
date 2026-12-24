import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { TEAM_ID, TEAM_NAME } from "./mocks";

/**
 * Tapping a player on the planner's pitch: his sheet, and what each action
 * does to the plan.
 */

interface SavedWeek {
  captain?: number;
  vice?: number;
  starters?: number[];
  transfers: Array<{ out: number; in: number }>;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript((id) => window.localStorage.setItem("hightz.teamId", JSON.stringify(id)), TEAM_ID);
  await page.goto("/planner");
  await expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();
});

const cards = (page: Page) => page.locator("[data-flip]");
const card = (page: Page, id: string) => page.locator(`[data-flip="${id}"]`);
const sheet = (page: Page) => page.getByRole("dialog");
const status = (page: Page) => page.getByRole("status");
const weekTab = (page: Page, n: number) => page.getByRole("button", { name: /^GW\s*\d+/ }).nth(n);
const armband = (page: Page, id: string) => card(page, id).getByLabel("Captain", { exact: true });
const lastWeek = (page: Page): Promise<SavedWeek> =>
  page.evaluate(() => {
    const weeks = JSON.parse(window.localStorage.getItem("hightz.plan.v3")!).weeks;
    return weeks[Object.keys(weeks).at(-1)!];
  });
/** The ids on the pitch in order: eleven starters, then keeper and three substitutes. */
const ids = (page: Page) => cards(page).evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.flip!));

/** A starter with neither armband. */
async function plainStarter(page: Page): Promise<string> {
  for (const id of (await ids(page)).slice(1, 11)) {
    if ((await card(page, id).getByLabel(/^(Captain|Vice captain)$/).count()) === 0) return id;
  }
  throw new Error("every starter has an armband");
}

test("captains a player for a later gameweek, and can undo it", async ({ page }) => {
  await weekTab(page, 1).click();
  const id = await plainStarter(page);
  await card(page, id).click();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole("button", { name: /^Make captain/ }).click();

  await expect(sheet(page)).toHaveCount(0);
  await expect(armband(page, id)).toBeVisible();
  await expect(status(page)).toContainText(/is captain from Gameweek \d+ until you change it/);
  await expect(card(page, id)).toBeFocused();

  await weekTab(page, 2).click();
  await expect(armband(page, id)).toBeVisible();
  await weekTab(page, 0).click();
  await expect(armband(page, id)).toHaveCount(0);

  await weekTab(page, 1).click();
  await card(page, id).click();
  await expect(sheet(page).getByRole("button", { name: /^Make captain/ })).toHaveAttribute("aria-disabled", "true");
  await sheet(page).getByRole("button", { name: /^Make vice-captain/ }).click();
  await expect(armband(page, id)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(armband(page, id)).toBeVisible();
});

test("brings a substitute on and captains him in one tap", async ({ page }) => {
  const id = (await ids(page))[12];
  await card(page, id).click();
  const captain = sheet(page).getByRole("button", { name: /^Make captain/ });
  await expect(captain).toContainText("Comes on for");
  await captain.click();

  // His new armband is in view, not under the message that announces it.
  await expect
    .poll(() =>
      armband(page, id).evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      }),
    )
    .toBe(true);
  await expect(status(page)).toContainText("is on for");
  expect((await ids(page)).slice(0, 11)).toContain(id);
  const week = await lastWeek(page);
  expect(week.captain).toBe(Number(id));
  expect(week.starters).toHaveLength(11);
});

test("substitutes by choosing from those who can legally swap", async ({ page }) => {
  const [keeper] = await ids(page);
  const reserve = (await ids(page))[11];
  await card(page, keeper).click();
  await sheet(page).getByRole("button", { name: /^Substitute/ }).click();
  await expect(status(page)).toContainText("Tap who swaps with");
  // Only the other keeper can take his place.
  await expect(page.locator('[data-flip][aria-disabled="true"]')).toHaveCount(13);

  await page.keyboard.press("Escape");
  await expect(page.locator('[data-flip][aria-disabled="true"]')).toHaveCount(0);

  await card(page, keeper).click();
  await sheet(page).getByRole("button", { name: /^Substitute/ }).click();
  await card(page, reserve).click();
  await expect(status(page)).toContainText("is on for");
  expect((await ids(page))[0]).toBe(reserve);
});

test("transfers a player out, and undoes it from the new player's sheet", async ({ page }) => {
  const id = await plainStarter(page);
  await page.getByRole("button", { name: /^Suggestions/ }).click();
  await card(page, id).click();
  await sheet(page).getByRole("button", { name: /^Transfer out/ }).click();

  const headline = page.locator("[data-headline]");
  // In view, and not behind the phone's header, tab bar or the strip above the pitch.
  await expect
    .poll(() =>
      headline.evaluate((el) => {
        const { left, top, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(left + 5, top + height / 2));
      }),
    )
    .toBe(true);
  await expect(headline).toContainText("Replacing");
  await page.locator('li > button[aria-disabled="false"]').first().click();
  await expect(status(page)).toContainText("is in for");
  await expect(card(page, id)).toHaveCount(0);

  const incoming = String((await lastWeek(page)).transfers[0].in);
  await expect(card(page, incoming)).toBeFocused();
  await card(page, incoming).click();
  await sheet(page).getByRole("button", { name: /^Undo his transfer/ }).click();
  await expect(card(page, id)).toBeVisible();
  expect((await lastWeek(page)).transfers).toHaveLength(0);
});

test("a squad with places still to fill has every action, and Remove", async ({ page }) => {
  // Empty one bench place, as a squad half built by hand would have.
  const [gone, benched] = (await ids(page)).slice(13);
  await page.evaluate((id) => {
    const plan = JSON.parse(window.localStorage.getItem("hightz.plan.v3")!);
    for (const slots of Object.values(plan.base.picks) as Array<Array<number | null>>) {
      const at = slots.indexOf(Number(id));
      if (at !== -1) slots[at] = null;
    }
    window.localStorage.setItem("hightz.plan.v3", JSON.stringify(plan));
  }, gone);
  await page.reload();
  await expect(cards(page)).toHaveCount(14);

  const id = await plainStarter(page);
  await card(page, id).click();
  await expect(sheet(page).getByRole("button", { name: /^Remove/ })).toBeVisible();
  await sheet(page).getByRole("button", { name: /^Make captain/ }).click();
  await expect(armband(page, id)).toBeVisible();

  // From the bench: on, and vice-captain, with the captain kept.
  await card(page, benched).click();
  await sheet(page).getByRole("button", { name: /^Make vice-captain/ }).click();
  await expect(card(page, benched).getByLabel("Vice captain", { exact: true })).toBeVisible();
  await expect(armband(page, id)).toBeVisible();
  await expect(cards(page)).toHaveCount(14);

  // A replacement takes his place, and Undo brings him back as captain.
  await card(page, id).click();
  await sheet(page).getByRole("button", { name: /^Transfer out/ }).click();
  await expect(page.locator("[data-headline]")).toContainText("Replacing");
  await page.locator('li > button[aria-disabled="false"]').first().click();
  await expect(status(page)).toContainText("is in for");
  await expect(cards(page)).toHaveCount(14);
  await expect(card(page, id)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(armband(page, id)).toBeVisible();
});

test("the sheet closes on Escape, its button and the backdrop, and gives focus back", async ({ page }) => {
  const id = (await ids(page))[1];
  const ways = [
    () => page.keyboard.press("Escape"),
    () => sheet(page).getByRole("button", { name: "Close" }).click(),
    () => page.mouse.click(5, 5),
  ];
  for (const close of ways) {
    await card(page, id).click();
    await expect(sheet(page).getByRole("heading")).toBeFocused();
    await close();
    await expect(sheet(page)).toHaveCount(0);
    await expect(card(page, id)).toBeFocused();
  }
});

test("the sheet is accessible, fits the screen and has finger-sized controls", async ({ page }, info) => {
  for (const at of [1, 12]) {
    await card(page, (await ids(page))[at]).click();
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(300);
    const { violations } = await new AxeBuilder({ page })
      .include("dialog")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);

    const { overflow, small } = await sheet(page).evaluate((el) => ({
      overflow: el.scrollWidth - el.clientWidth,
      small: [...el.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().height < 44).length,
    }));
    expect(overflow).toBe(0);
    if (info.project.name === "phone") expect(small).toBe(0);
    await page.keyboard.press("Escape");
  }
});
