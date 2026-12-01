import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

/*
 * The desktop sidebar: an icon rail that opens over the page on hover and
 * closes when the pointer leaves, like the Claude app's; a button pins it open.
 */

test.skip(({ isMobile }) => isMobile, "the hover rail is desktop only; phones use the drawer");

const nav = (page: Page) => page.locator("#site-nav");
const width = async (page: Page) => Math.round((await nav(page).boundingBox())!.width);
const pageLeft = async (page: Page) => Math.round((await page.locator("[data-page]").boundingBox())!.x);
const iconBoxes = (page: Page) =>
  page.locator("#site-nav nav a svg").evaluateAll((icons) =>
    icons.map((icon) => {
      const box = icon.getBoundingClientRect();
      return [Math.round(box.x), Math.round(box.y)];
    }),
  );

test.beforeEach(async ({ page }) => {
  await page.goto("/fixtures");
  await page.mouse.move(900, 500);
});

test("starts as a rail; hovering opens it over the page, leaving closes it", async ({ page }) => {
  expect(await width(page)).toBe(57);
  const left = await pageLeft(page);

  await page.mouse.move(28, 400);
  await expect.poll(() => width(page)).toBe(240);
  await expect(nav(page).getByText("Fixtures", { exact: true })).toBeVisible();
  // Opened over the page, not beside it: nothing underneath moved.
  expect(await pageLeft(page)).toBe(left);

  await page.mouse.move(900, 500);
  await expect.poll(() => width(page)).toBe(57);
});

test("a pointer passing straight over the rail does not open it", async ({ page }) => {
  await page.mouse.move(28, 400);
  await page.mouse.move(900, 400);
  await page.waitForTimeout(400);
  expect(await width(page)).toBe(57);
});

test("no icon moves when it opens", async ({ page }) => {
  const rail = await iconBoxes(page);
  await page.mouse.move(28, 400);
  await expect.poll(() => width(page)).toBe(240);
  expect(await iconBoxes(page)).toEqual(rail);
});

test("the button pins it open, and that is remembered", async ({ page }) => {
  await page.mouse.move(28, 28);
  await nav(page).getByRole("button", { name: "Keep sidebar open" }).click();
  await page.mouse.move(900, 500);
  await page.waitForTimeout(400);
  expect(await width(page)).toBe(240);
  expect(await pageLeft(page)).toBe(240);

  await page.reload();
  expect(await width(page)).toBe(240);

  await nav(page).getByRole("button", { name: "Collapse sidebar" }).click();
  await page.mouse.move(900, 500);
  await expect.poll(() => width(page)).toBe(57);
});

test("keyboard focus opens it and Escape closes it", async ({ page }) => {
  await nav(page).locator('nav a[href="/"]').focus();
  await expect.poll(() => width(page)).toBe(240);
  await page.keyboard.press("Escape");
  await expect.poll(() => width(page)).toBe(57);
});

test("the pin button stays put when the sidebar opens", async ({ page }) => {
  const button = nav(page).getByRole("button", { name: "Keep sidebar open" });
  const before = await button.boundingBox();
  await page.mouse.move(28, 28);
  await expect.poll(() => width(page)).toBe(240);
  expect(await button.boundingBox()).toEqual(before);
});
