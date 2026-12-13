import { expect, test } from "./fixtures";
import { TEAM_ID, TEAM_NAME } from "./mocks";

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

  const first = section.getByRole("listitem").first();
  const incoming = (await first.getByRole("link").first().textContent())!.trim();
  await first.getByRole("button", { name: "Add to plan" }).click();
  await expect(first.getByRole("link", { name: "In your plan" })).toBeVisible();

  await first.getByRole("link", { name: "In your plan" }).click();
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
