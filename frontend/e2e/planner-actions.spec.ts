import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { TEAM_ID, TEAM_NAME } from "./mocks";
import { PLANNER } from "../content/copy";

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

const cards = (page: Page) => page.locator("[data-player]");
const card = (page: Page, id: string) => page.locator(`[data-player="${id}"]`);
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
const ids = (page: Page) => cards(page).evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.player!));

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
  await expect(status(page)).toContainText("is highlighted");
  // Only the other keeper can take his place.
  await expect(page.locator('[data-player][aria-disabled="true"]')).toHaveCount(13);

  await page.keyboard.press("Escape");
  await expect(page.locator('[data-player][aria-disabled="true"]')).toHaveCount(0);

  await card(page, keeper).click();
  await sheet(page).getByRole("button", { name: /^Substitute/ }).click();
  await card(page, reserve).click();
  await expect(status(page)).toContainText("is on for");
  expect((await ids(page))[0]).toBe(reserve);
});

test("the arrows on a card swap two players without opening a sheet", async ({ page }) => {
  const all = await ids(page);
  const [keeper, reserve] = [all[0], all[11]];
  const arrows = (id: string) => page.locator(`[data-flip="${id}"] [data-swap]`);
  await expect(page.locator("[data-swap]")).toHaveCount(15);

  await arrows(keeper).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(status(page)).toContainText("is highlighted");
  // His own, to call it off, and the other keeper's.
  await expect(page.locator("[data-swap]")).toHaveCount(2);
  await arrows(keeper).click();
  await expect(page.locator("[data-swap]")).toHaveCount(15);

  await arrows(keeper).click();
  await arrows(reserve).click();
  await expect(status(page)).toContainText("is on for");
  expect((await ids(page))[0]).toBe(reserve);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect((await ids(page))[0]).toBe(keeper);
});

test("a highlighted player is transferred for whoever is picked in the list, or swapped with a teammate", async ({ page }) => {
  const id = await plainStarter(page);
  const highlight = (who: string) => page.locator(`[data-flip="${who}"] [data-swap]`).click();
  const market = page.locator('li > button[aria-disabled="false"]');

  // Nobody highlighted: picking from the list changes nothing.
  await market.first().click();
  await expect(card(page, id)).toBeVisible();
  await expect(page.locator("[data-headline]")).toHaveCount(0);

  await highlight(id);
  await expect(page.locator("[data-headline]")).toContainText("Replacing");
  // Someone he can't be sold for says why and changes nothing.
  await page.locator('li > button[aria-disabled="true"]').first().click({ force: true });
  await expect(card(page, id)).toBeVisible();
  await expect(page.locator("[data-headline]")).toContainText("Replacing");

  await market.first().click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(status(page)).toContainText("is in for");
  await expect(card(page, id)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(card(page, id)).toBeVisible();

  // The same highlight, and a legal substitute tapped instead.
  await highlight(id);
  const legal = await page
    .locator('[data-player]:not([aria-disabled="true"])')
    .evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.player!));
  const on = (await ids(page)).slice(11).find((other) => legal.includes(other))!;
  await card(page, on).click();
  await expect(status(page)).toContainText("is on for");
  expect((await ids(page)).slice(0, 11)).toContain(on);
});

const rows = (page: Page) => page.locator("li > button[aria-disabled]");
const tagged = (page: Page) => rows(page).filter({ hasText: "In squad" });

test("the player list tags everyone in the squad for the gameweek viewed", async ({ page }) => {
  // A page of the list at a time: show everyone.
  const more = page.getByRole("button", { name: /^Show \d+ more$/ });
  const showAll = async () => {
    while (await more.count()) await more.click();
  };
  await showAll();
  await expect(tagged(page)).toHaveCount(15);

  const id = await plainStarter(page);
  await weekTab(page, 1).click();
  await page.locator(`[data-flip="${id}"] [data-swap]`).click();
  await showAll();
  // The tag stands in for the refusal, which is still there to point at.
  await expect(tagged(page).first()).toHaveAttribute("aria-disabled", "true");
  await expect(tagged(page).first()).toHaveAttribute("title", "Already in your squad");
  await expect(rows(page).getByText("Already in your squad")).toHaveCount(0);
  // Nor does it fade with the rest of the row.
  const opacity = await tagged(page).first().getByText("In squad").evaluate((el) => {
    let seen = 1;
    for (let at: Element | null = el; at; at = at.parentElement) seen *= Number(getComputedStyle(at).opacity);
    return seen;
  });
  expect(opacity).toBe(1);

  const bought = page.locator('li > button[aria-disabled="false"]').first();
  const name = (await bought.locator(".truncate").first().textContent())!;
  await bought.click();
  await expect(status(page)).toContainText("is in for");
  await page.getByLabel("Search players").fill(name);
  await expect(tagged(page).filter({ hasText: name }).first()).toBeVisible();
  // He is not in the squad the week before.
  const tags = await tagged(page).count();
  await weekTab(page, 0).click();
  await expect(tagged(page)).toHaveCount(tags - 1);
});

test("the player list sorts by its headings, in step with the Sort menu", async ({ page }) => {
  const menu = page.getByLabel("Sort", { exact: true });
  const heading = (name: string) => page.getByRole("button", { name });
  const prices = () => rows(page).evaluateAll((all) => all.map((el) => Number(el.children[3].textContent)));
  const sorted = (list: number[], sign: number) => [...list].sort((a, b) => sign * (a - b));

  await expect(heading("xP: sorted by xP this week, highest first")).toContainText("▼");
  await page.getByRole("button", { name: /^Show \d+ more$/ }).click();
  await expect(rows(page)).toHaveCount(100);
  // Turned round and back again is a new list each time, from the top.
  await heading("xP: sorted by xP this week, highest first").click();
  await heading("xP: sorted by xP this week, lowest first").click();
  await expect(heading("xP: sorted by xP this week, highest first")).toBeVisible();
  await expect(rows(page)).toHaveCount(50);
  await page.getByRole("button", { name: /^Show \d+ more$/ }).click();
  await expect(rows(page)).toHaveCount(100);

  await heading("£: sort by Price").click();
  await expect(menu).toHaveValue("price");
  await expect(rows(page)).toHaveCount(50);
  const dearest = await prices();
  expect(dearest).toEqual(sorted(dearest, -1));

  await heading("£: sorted by Price, highest first").click();
  await expect(heading("£: sorted by Price, lowest first")).toContainText("▲");
  const cheapest = await prices();
  expect(cheapest).toEqual(sorted(cheapest, 1));
  expect(cheapest[0]).toBeLessThan(dearest[0]);

  // The menu starts each sort the useful way round again.
  await menu.selectOption({ label: "xP to the end" });
  await expect(heading("xP+: sorted by xP to the end, highest first")).toBeVisible();
  await menu.selectOption({ label: "Price" });
  await expect(heading("£: sorted by Price, highest first")).toBeVisible();

  await menu.selectOption({ label: "Next 3 fixtures" });
  await expect(page.locator('[aria-label="Next 3: sorted by Next 3 fixtures, easiest first"]')).toHaveCount(1);
  const xp = await rows(page).evaluateAll((all) =>
    all.map((el) => ({
      ease: [...el.querySelectorAll('[title^="Difficulty"]')].reduce(
        (sum, match) => sum + 6 - Number(match.getAttribute("title")!.match(/\d/)![0]),
        0,
      ),
      xp: Number(el.children[1].textContent),
    })),
  );
  expect(xp).toEqual([...xp].sort((a, b) => b.ease - a.ease || b.xp - a.xp));
});

test("tapping the list with nobody highlighted keeps the last Undo", async ({ page }) => {
  const id = await plainStarter(page);
  await page.locator(`[data-flip="${id}"] [data-swap]`).click();
  await page.locator('li > button[aria-disabled="false"]').first().click();
  await expect(status(page)).toContainText("is in for");
  await expect(card(page, id)).toHaveCount(0);

  await rows(page).first().click();
  await expect(status(page)).toContainText("is in for");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(card(page, id)).toBeVisible();

  // Undo beside a message at the top of the page is kept with its message.
  await page.getByRole("button", { name: "Optimise", exact: true }).click();
  await rows(page).first().click();
  await expect(page.getByText(/^Optimised GW/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
});

test("Undo shows only beside the message it belongs to", async ({ page }) => {
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const optimised = page.getByText(/^Optimised GW/);
  await page.getByRole("button", { name: "Optimise", exact: true }).click();
  await expect(undo).toBeVisible();
  // In another gameweek it is not on offer, and a tap in the list still answers.
  await weekTab(page, 1).click();
  await expect(undo).toHaveCount(0);
  await rows(page).first().click();
  await expect(optimised).toHaveCount(0);
  await expect(page.getByText(PLANNER.selectToReplace)).toBeVisible();

  await page.getByRole("button", { name: "Optimise", exact: true }).click();
  await expect(undo).toBeVisible();
  await page.route("**/api/picks/**", (route) => route.fulfill({ status: 503, json: { error: "FPL is down." } }));
  await page.getByRole("button", { name: "Load my team" }).click();
  await expect(page.getByText("FPL is down.")).toBeVisible();
  await expect(undo).toHaveCount(0);
});

/** The middle of a card's lower half, clear of its arrows. */
async function middle(page: Page, id: string) {
  // A card on the move measures where it is passing, not where it will be.
  await card(page, id).evaluate((el) =>
    Promise.allSettled(el.closest("[data-flip]")!.getAnimations().map((a) => a.finished)),
  );
  const box = (await card(page, id).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height * 0.6 };
}

test("dragging a card with a mouse swaps two players, legally or not at all", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "a phone has no mouse");
  const before = await ids(page);
  const [forward, reserveKeeper, substitute] = [before[10], before[11], before[12]];
  // The bench in the middle, so the forwards are in view with it.
  await card(page, substitute).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const lift = async (id: string) => {
    const from = await middle(page, id);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y + 10);
    await expect(page.locator(".card-ghost")).toHaveCount(1);
  };
  const over = async (id: string) => {
    const to = await middle(page, id);
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await expect(page.locator(`[data-flip="${id}"]`)).toHaveAttribute("data-over", "");
  };

  // Onto someone he can't swap with: refused, and nothing changes.
  await lift(forward);
  await expect(card(page, reserveKeeper)).toHaveAttribute("aria-disabled", "true");
  await over(reserveKeeper);
  await page.mouse.up();
  await expect(status(page)).toContainText("can't swap");
  await expect(page.locator(".card-ghost")).toHaveCount(0);
  await expect(page.locator('[data-player][aria-disabled="true"]')).toHaveCount(0);
  expect(await ids(page)).toEqual(before);

  // Escape puts him back.
  await lift(substitute);
  await over(forward);
  await page.keyboard.press("Escape");
  await expect(page.locator(".card-ghost")).toHaveCount(0);
  await page.mouse.up();
  expect(await ids(page)).toEqual(before);
  await expect(sheet(page)).toHaveCount(0);

  // Onto the last starter he can replace.
  await lift(substitute);
  const legal = await page
    .locator('[data-player]:not([aria-disabled="true"])')
    .evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.player!));
  const off = before.slice(0, 11).findLast((id) => legal.includes(id))!;
  await over(off);
  await page.mouse.up();
  await expect(status(page)).toContainText("is on for");
  const after = await ids(page);
  expect(after.slice(0, 11)).toContain(substitute);
  expect(after.slice(11)).toContain(off);
  await expect(sheet(page)).toHaveCount(0);

  // A plain click still opens his sheet.
  await card(page, substitute).click();
  await expect(sheet(page)).toBeVisible();
});

test("holding a card with a finger drags it, and a swipe still scrolls", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "needs a touch screen");
  const before = await ids(page);
  const [first, second] = [before[12], before[13]];
  await card(page, first).scrollIntoViewIfNeeded();
  const client = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });

  const swipe = await middle(page, first);
  const scrolled = await page.evaluate(() => window.scrollY);
  await touch("touchStart", swipe);
  for (let step = 1; step <= 5; step++) await touch("touchMove", { x: swipe.x, y: swipe.y + step * 30 });
  await expect(page.locator(".card-ghost")).toHaveCount(0);
  await touch("touchEnd");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(scrolled);

  // Pressed while the page still glides, a card stays where it is.
  await touch("touchStart", swipe);
  await page.waitForTimeout(400);
  await expect(page.locator(".card-ghost")).toHaveCount(0);
  await touch("touchEnd");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);

  await card(page, first).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

  // Two substitutes change places on the bench.
  const [a, b] = [await middle(page, first), await middle(page, second)];
  await touch("touchStart", a);
  await expect(page.locator(".card-ghost")).toHaveCount(1);
  // Lifting it moves nothing else.
  expect(Math.abs((await middle(page, first)).y - a.y)).toBeLessThan(4);
  for (let step = 1; step <= 5; step++) {
    await touch("touchMove", { x: a.x + ((b.x - a.x) * step) / 5, y: a.y });
  }
  await expect(page.locator(`[data-flip="${second}"]`)).toHaveAttribute("data-over", "");
  await touch("touchEnd");
  await expect(status(page)).toContainText("swapped places on the bench");
  expect((await ids(page)).slice(12, 14)).toEqual([second, first]);
  await expect(sheet(page)).toHaveCount(0);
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
