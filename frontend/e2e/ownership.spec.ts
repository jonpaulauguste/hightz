import { readFileSync } from "node:fs";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { now, TEAM_ID } from "./mocks";

/**
 * Ownership for the team you are playing now: after a deadline the page must
 * show that gameweek's fifteen, not only last week's or next week's.
 */

const read = <T>(file: string) =>
  JSON.parse(readFileSync(join(process.cwd(), "data", file), "utf-8")) as T;

const sample = read<{ gameweek: number }>("eo.json").gameweek;
const gameweeks = read<Array<{ id: number; deadline_time: string }>>("gameweeks.json");

/** An hour after a gameweek's deadline. */
const justAfter = (id: number) =>
  new Date(Date.parse(gameweeks.find((gw) => gw.id === id)!.deadline_time) + 3_600_000);

const connect = (page: Page) =>
  page.addInitScript((id) => window.localStorage.setItem("hightz.teamId", JSON.stringify(id)), TEAM_ID);

const squad = (page: Page, gameweek: number) =>
  page.getByRole("region", { name: `Your Gameweek ${gameweek} squad` });

/** What FPL says about the gameweek now: registered last, so it wins over the fixtures' mock. */
const live = (page: Page, currentEvent: number, currentEventFinished: boolean) =>
  page.route("**/api/now", (route) => route.fulfill({ json: { ...now, currentEvent, currentEventFinished } }));

test("opens on the gameweek being played, with all fifteen of your players", async ({ page }) => {
  await connect(page);
  await page.clock.setFixedTime(justAfter(sample));
  await live(page, sample, false);
  const asked = page.waitForRequest((r) => r.url().endsWith(`/api/picks/${TEAM_ID}/${sample}`));
  await page.goto("/ownership");
  await asked;

  await expect(page.getByRole("button", { name: `Gameweek ${sample} · playing now` })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const section = squad(page, sample);
  // Header row, eleven, the bench's own heading row, four.
  await expect(section.getByRole("row")).toHaveCount(17);
  await expect(section.getByRole("rowheader")).toHaveCount(15);
  await expect(section.getByRole("columnheader", { name: "Owned" })).toBeVisible();
  await expect(page.getByText(/still being counted/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Working against you" })).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("shows your new team before its ownership has been counted", async ({ page }) => {
  await connect(page);
  await page.clock.setFixedTime(justAfter(sample + 1));
  await live(page, sample + 1, false);
  const asked = page.waitForRequest((r) => r.url().endsWith(`/api/picks/${TEAM_ID}/${sample + 1}`));
  await page.goto("/ownership");
  await asked;

  await expect(squad(page, sample + 1).getByRole("rowheader")).toHaveCount(15);
  await expect(page.getByText(`Gameweek ${sample + 1} ownership is still being counted`)).toBeVisible();
  await expect(page.getByRole("columnheader", { name: `GW${sample} EO` }).first()).toBeVisible();
});

test("moves on to your planned team once the gameweek is over, and back", async ({ page }) => {
  await connect(page);
  await page.clock.setFixedTime(justAfter(sample));
  await live(page, sample, true);
  // The planner saves your squad, which is what the planned view reads.
  await page.goto("/planner");
  await expect(page.getByText(/^Loaded Test Eleven FC/)).toBeVisible();
  await page.goto("/ownership");

  await expect(page.getByRole("button", { name: `Gameweek ${sample + 1} · planned` })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(squad(page, sample + 1).getByRole("rowheader")).toHaveCount(15);

  await page.getByRole("button", { name: `Gameweek ${sample} · last played` }).click();
  await expect(squad(page, sample).getByRole("rowheader")).toHaveCount(15);
});

test("asks for your team when it has none", async ({ page }) => {
  await page.clock.setFixedTime(justAfter(sample));
  await page.goto("/ownership");
  await expect(page.getByText(`Add your team ID above to see your Gameweek ${sample} squad.`)).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(1);
});

test("says so when your team cannot be loaded", async ({ page }) => {
  await connect(page);
  await page.clock.setFixedTime(justAfter(sample));
  await page.route("**/api/picks/**", (route) =>
    route.fulfill({ status: 404, json: { error: "No confirmed squad for that gameweek yet." } }),
  );
  await page.goto("/ownership");
  await expect(page.getByText("No confirmed squad for that gameweek yet.")).toBeVisible();
});
