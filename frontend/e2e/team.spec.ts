import AxeBuilder from "@axe-core/playwright";

import { expect, test } from "./fixtures";
import { entryLive, pricesAfterARise, squadValue, TEAM_ID, TEAM_NAME } from "./mocks";

/**
 * Acting on your own team: the best transfers on My team, and a planner that
 * opens on your squad. The squad is e2e/mocks.ts's cheap fifteen, so there is
 * always an upgrade to suggest.
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript((id) => window.localStorage.setItem("hightz.teamId", JSON.stringify(id)), TEAM_ID);
});

test("My team suggests transfers and adds one to the plan", async ({ page }) => {
  await page.goto("/team");
  const section = page.locator("section", { has: page.getByRole("heading", { name: /^Best transfers for Gameweek/ }) });
  await expect(section).toBeVisible();
  await expect(section.getByRole("listitem")).toHaveCount(3);

  await expect(section.getByRole("note")).toContainText(/Roll it|Worth making now/);

  const first = section.getByRole("listitem").first();
  const incoming = (await first.getByRole("link").first().textContent())!.trim();
  await first.getByRole("button", { name: "Add to plan" }).click();
  // The move is now part of the squad, and the next suggestions start from it.
  const planned = section.getByRole("status");
  await expect(planned).toContainText(incoming);
  await expect(planned).toBeFocused();

  await planned.getByRole("link", { name: "Change in Planner" }).click();
  await expect(page).toHaveURL(/\/planner$/);
  await expect(page.getByRole("heading", { name: /transfers$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo this transfer" })).toHaveCount(1);
  await expect(page.getByText(incoming, { exact: true }).first()).toBeVisible();
});

test("the planner opens on your team", async ({ page }) => {
  await page.goto("/planner");
  await expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();
});

test("the planner brings an older load of your team up to date", async ({ page }) => {
  await page.goto("/planner");
  await expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();
  // Pretend the plan was loaded a week earlier.
  await page.evaluate(() => {
    const plan = JSON.parse(window.localStorage.getItem("hightz.plan.v3")!);
    plan.source.gameweek = 9;
    plan.bank = 0;
    window.localStorage.setItem("hightz.plan.v3", JSON.stringify(plan));
  });
  await page.reload();
  await expect(page.getByText(`Updated ${TEAM_NAME} to your Gameweek 10 squad.`)).toBeVisible();
  await expect(page.getByText("£0.5m").first()).toBeVisible();
});

test("Optimise sets the eleven, both armbands and the bench, and can be undone", async ({ page }) => {
  await page.goto("/planner");
  await expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();

  await page.getByRole("button", { name: "Optimise" }).click();
  await expect(page.getByText(/^Optimised GW\d+: best eleven, captain, vice-captain and bench order/)).toBeVisible();
  await expect(page.getByLabel("Captain", { exact: true })).toHaveCount(1);
  await expect(page.getByLabel("Vice captain", { exact: true })).toHaveCount(1);

  const saved = await page.evaluate(() => JSON.parse(window.localStorage.getItem("hightz.plan.v3")!).weeks);
  const week = Object.values(saved)[0] as { starters: number[]; vice: number; bench: number[] };
  expect(week.starters).toHaveLength(11);
  expect(week.bench).toHaveLength(3);

  await page.getByRole("button", { name: "Undo" }).click();
  const undone = await page.evaluate(() => JSON.parse(window.localStorage.getItem("hightz.plan.v3")!).weeks);
  expect(Object.values(undone).every((w) => (w as { vice?: number }).vice === undefined)).toBe(true);
});

test("My team's Differential toggle weighs transfers by ownership in the band above", async ({ page }) => {
  await page.goto("/team");
  const section = page.locator("section", { has: page.getByRole("heading", { name: /^Best transfers for Gameweek/ }) });
  await expect(section.getByRole("listitem").first()).toBeVisible();
  await section.getByRole("button", { name: "Differential" }).click();
  await expect(section.getByRole("button", { name: "Differential" })).toHaveAttribute("aria-pressed", "true");
  await expect(section.getByText(/Weighted by how few managers in the 10k to 100k band/)).toBeVisible();
  await expect(section.getByText("on the 10k to 100k band").first()).toBeVisible();
});

test("the Differentials view chases the band above your rank", async ({ page }) => {
  await page.goto("/ownership/differentials");
  await expect(page.getByText(/so you are chasing the 10k to 100k band/)).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
});

test("My team weighs two transfers together and adds both to the plan", async ({ page }) => {
  await page.goto("/team");
  const section = page.locator("section", { has: page.getByRole("heading", { name: /^Best transfers for Gameweek/ }) });
  await expect(section.getByRole("listitem").first()).toBeVisible();
  // The mock squad has £0.5m and nobody cheaper to sell, so pairs only fit on a
  // longer run; either way the view answers.
  await section.getByRole("button", { name: "2 moves" }).click();
  await expect(section.getByRole("button", { name: "2 moves" })).toHaveAttribute("aria-pressed", "true");
  const add = section.getByRole("button", { name: "Add all to plan" }).first();
  await expect(add.or(section.getByText(/^No set of 2 transfers beats rolling/))).toBeVisible();
  if (await add.isVisible()) {
    await add.click();
    await expect(section.getByRole("status")).toContainText("In your plan");
  }
});

test("the planner suggests two moves together, makes them all, and can undo them", async ({ page }) => {
  await page.goto("/planner");
  await expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();
  const makeAll = page.getByRole("button", { name: "Make all" });
  const pressed = (label: string) =>
    page.getByRole("group", { name: label, exact: true }).locator('[aria-pressed="true"]');

  await page.getByRole("button", { name: /^Suggestions/ }).click();
  await expect(pressed("Moves")).toHaveText("1 move");
  await page.getByRole("button", { name: "2 moves" }).click();
  await expect(makeAll.first().or(page.getByText(/^No set of 2 transfers beats rolling/))).toBeVisible();
  // Nothing found still leaves a way back.
  await expect(page.getByRole("button", { name: "1 move" })).toBeVisible();

  // The mock squad has little to spend, so give it enough that a pair always fits.
  await page.evaluate(() => {
    const plan = JSON.parse(window.localStorage.getItem("hightz.plan.v3")!);
    plan.bank = 20;
    window.localStorage.setItem("hightz.plan.v3", JSON.stringify(plan));
  });
  await page.reload();
  await page.getByRole("button", { name: /^Suggestions/ }).click();
  await page.getByRole("button", { name: "2 moves" }).click();
  await makeAll.first().click();

  const made = page.getByRole("button", { name: "Undo this transfer" });
  await expect(made).toHaveCount(2);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeInViewport();
  await undo.click();
  await expect(made).toHaveCount(0);
});

test("the planner's span always fits the gameweeks left", async ({ page }) => {
  await page.goto("/planner");
  await expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();
  await page.getByRole("button", { name: /^Suggestions/ }).click();
  const over = page.getByRole("group", { name: "Over", exact: true });
  const pressed = over.locator('[aria-pressed="true"]');
  await over.getByRole("button", { name: "5 GWs" }).click();
  await expect(pressed).toHaveText("5 GWs");

  await page.getByRole("button", { name: /^GW\s*\d+/ }).last().click();
  await expect(over.getByRole("button")).toHaveCount(1);
  await expect(pressed).toHaveText("Next GW");
});

test("the Differentials EO slider lets higher-owned players in", async ({ page }) => {
  await page.goto("/ownership/differentials");
  const slider = page.getByRole("slider");
  const eoCells = page.getByRole("table").locator("tbody tr td:nth-of-type(3)");
  const highest = async () =>
    Math.max(...(await eoCells.allTextContents()).map((t) => Number.parseFloat(t)));
  // Retried until it takes: a fill before hydration is lost.
  const setTo = (value: string) =>
    expect(async () => {
      await slider.fill(value);
      await expect(page.getByText(`${value}%`, { exact: true })).toBeVisible({ timeout: 500 });
    }).toPass();
  await setTo("5");
  await expect.poll(highest).toBeLessThanOrEqual(5);
  await page.getByRole("button", { name: "xP", exact: true }).click();
  await setTo("100");
  await expect.poll(highest).toBeGreaterThan(5);
});

test("My team shows the live gameweek on a pitch", async ({ page }) => {
  await page.goto("/team");
  const eleven = page.getByRole("group", { name: "Starting eleven" });
  await expect(eleven.getByRole("button")).toHaveCount(11);
  await expect(page.getByRole("group", { name: "Bench", exact: true }).getByRole("button")).toHaveCount(4);

  // The captain's nine count twice; the vice-captain has no score to show yet.
  await expect(eleven.getByRole("button", { name: /, captain, 18 points, match finished$/ })).toHaveCount(1);
  await expect(eleven.getByRole("button", { name: /, vice-captain, no score yet, still to play$/ })).toHaveCount(1);
});

test("tapping a player on the live pitch shows where the points came from", async ({ page }) => {
  await page.goto("/team");
  const card = page.getByRole("button", { name: /, captain, 18 points/ });
  await card.click();

  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("row", { name: /^Goals 1 \+4$/ })).toBeVisible();
  await expect(sheet.getByText("9 × 2")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(card).toBeFocused();
});

test("an open player sheet follows the live score", async ({ page }) => {
  // Still being played, so the page keeps asking; a poll later the score has moved.
  let goals = 1;
  await page.route(/\/api\/entry\/\d+\/live\/\d+$/, (route) =>
    route.fulfill({
      json: {
        ...entryLive,
        fixtures: entryLive.fixtures.map((f) => ({ ...f, finished: false })),
        players: entryLive.players.map((p) =>
          p.isCaptain
            ? { ...p, points: 5 + goals * 4, breakdown: [{ stat: "goals_scored", value: goals, points: goals * 4 }] }
            : p,
        ),
      },
    }),
  );
  await page.clock.install();
  await page.goto("/team");
  await page.getByRole("button", { name: /, captain, 18 points/ }).click();
  await expect(page.getByRole("dialog").getByText("9 × 2")).toBeVisible();

  goals = 2;
  await page.clock.fastForward("01:05");
  await expect(page.getByRole("dialog").getByText("13 × 2")).toBeVisible();
});

test("the live pitch fits a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/team");
  await expect(page.getByRole("group", { name: "Starting eleven" }).getByRole("button")).toHaveCount(11);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test("the live pitch does not move when the picks arrive", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/entry\/\d+\/live\/\d+$/, async (route) => {
    await held;
    await route.fulfill({ json: entryLive });
  });
  await page.goto("/team");
  await expect(page.getByText("Fetching your team sheet")).toBeVisible();
  const eleven = page.getByRole("group", { name: "Starting eleven" });
  const top = async () => (await eleven.boundingBox())!.y;
  const before = await top();

  release();
  await expect(eleven.getByRole("button")).toHaveCount(11);
  expect(Math.abs((await top()) - before)).toBeLessThan(4);
});

test("My team's money is your squad today, and follows the moves you plan", async ({ page }) => {
  await page.goto("/team");
  const figure = (label: string) => page.getByText(label, { exact: true }).locator("..");
  // Today's prices plus the bank, not the £101.2m FPL recorded at the deadline.
  await expect(figure("Squad value")).toContainText(`£${squadValue.toFixed(1)}m`);
  await expect(figure("In the bank")).toContainText("£0.5m");

  const section = page.locator("section", { has: page.getByRole("heading", { name: /^Best transfers for Gameweek/ }) });
  await section.getByRole("listitem").first().getByRole("button", { name: "Add to plan" }).click();

  await expect(page.getByText("Includes your planned moves")).toBeVisible();
  const header = (await section.getByText(/in the bank$/).textContent())!;
  await expect(figure("In the bank")).toContainText(header.match(/£[\d.]+m/)![0]);
});

test("a price rise overnight shows in the squad value", async ({ page }) => {
  await page.route("**/api/prices", (route) => route.fulfill({ json: pricesAfterARise() }));
  await page.goto("/team");
  const value = page.getByText("Squad value", { exact: true }).locator("..");
  await expect(value).toContainText(`£${(squadValue + 0.1).toFixed(1)}m`);
});

test("My team says when it cannot tell what you paid", async ({ page }) => {
  await page.route(/\/api\/entry\/\d+\/purchases$/, (route) =>
    route.fulfill({ status: 502, json: { error: "Down." } }),
  );
  await page.goto("/team");
  await expect(page.getByText(/sales are counted at today.s price/)).toBeVisible();
});
