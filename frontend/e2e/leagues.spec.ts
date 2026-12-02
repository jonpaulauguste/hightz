import { expect, test } from "./fixtures";
import { H2H_NAME, LEAGUE_NAME, RIVAL_NAME, TEAM_ID } from "./mocks";

/** Mini-leagues on My team: head-to-head, past gameweeks, and past the first fifty. */

test.beforeEach(async ({ page }) => {
  await page.addInitScript((id) => window.localStorage.setItem("hightz.teamId", JSON.stringify(id)), TEAM_ID);
});

test("a head-to-head league shows the match and the live table", async ({ page }) => {
  await page.goto("/team");
  await page.getByRole("button", { name: new RegExp(H2H_NAME) }).click();
  await expect(page.getByRole("heading", { name: H2H_NAME })).toBeVisible();
  await expect(page.getByText("You are winning.")).toBeVisible();
  await expect(page.getByRole("cell", { name: new RegExp(RIVAL_NAME) })).toBeVisible();

  // The choice survives a reload, kind and all.
  await page.reload();
  await expect(page.getByRole("heading", { name: H2H_NAME })).toBeVisible();
});

test("an earlier gameweek is ranked on its own points", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(new URL(request.url()).pathname));
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: LEAGUE_NAME })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Total" })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Gameweek" });
  const current = Number((await nav.getByText(/^Gameweek \d+$/).textContent())!.replace("Gameweek ", ""));
  await nav.getByRole("button", { name: `GW${current - 1}` }).click();
  await expect(nav.getByText(`Gameweek ${current - 1}`)).toBeVisible();
  await expect.poll(() => requested.some((path) => path.endsWith(`/live/${current - 1}`))).toBe(true);
  await expect(page.getByRole("columnheader", { name: "Total" })).toHaveCount(0);

  await nav.getByRole("button", { name: "Back to live" }).click();
  await expect(page.getByRole("columnheader", { name: "Total" })).toBeVisible();
});

test("the table pages past the first fifty", async ({ page }) => {
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: LEAGUE_NAME })).toBeVisible();
  const next = page.waitForRequest((request) => request.url().includes("?page=2"));
  await page.getByRole("button", { name: "Next 50" }).click();
  await next;
  await expect(page.getByText(/^Managers 51/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Jump to you" })).toBeVisible();
});
