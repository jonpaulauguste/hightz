import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { TEAM_ID, TEAM_NAME } from "./mocks";

/**
 * The pages are built once a day, so for hours after a deadline they are built
 * around a gameweek that has gone. The browser's clock puts that right. Times
 * come from the data the pages were built from, never from today's date.
 */

const read = <T,>(name: string): T => JSON.parse(readFileSync(join(process.cwd(), "data", `${name}.json`), "utf-8")) as T;
const gameweeks = read<Array<{ id: number; deadline_time: string; is_next: number; finished: number }>>("gameweeks");
const players = read<Array<{ id: number; team: string; position: string; price: number; proj?: number[] }>>("players");
const fixtures = read<Array<{ event: number | null; home: string; away: string }>>("fixtures");

const nextId = gameweeks.find((gw) => gw.is_next === 1)?.id;
/** The gameweeks the pages were built with, as getHorizon picks them. */
const built = gameweeks.filter((gw) => (nextId ? gw.id >= nextId : gw.finished === 0)).slice(0, 15);
const MINUTE = 60_000;

/** Set the clock to a minute either side of the deadline of the nth gameweek built. */
const clockAt = (page: Page, n: number, side: "before" | "after") =>
  page.clock.setFixedTime(Date.parse(built[n].deadline_time) + (side === "after" ? MINUTE : -MINUTE));

const weeks = (page: Page) => page.getByRole("button", { name: /^GW\s*\d+/ });
const loaded = (page: Page) => expect(page.getByText(`Loaded ${TEAM_NAME} as of Gameweek 10.`)).toBeVisible();

test.skip(built.length < 4, "too little of the season is left");

test.beforeEach(async ({ page }) => {
  await page.addInitScript((id) => window.localStorage.setItem("hightz.teamId", JSON.stringify(id)), TEAM_ID);
});

for (const [side, first] of [["before", 0], ["after", 1]] as const) {
  test(`just ${side} a deadline the planner shows the right gameweeks, points and fixtures`, async ({ page }) => {
    await clockAt(page, 0, side);
    await page.goto("/planner");
    await loaded(page);
    await expect(weeks(page)).toHaveCount(built.length - first);
    await expect(weeks(page).first()).toContainText(`GW${built[first].id}`);
    await expect(weeks(page).first()).toHaveAttribute("aria-pressed", "true");

    // Whoever on the pitch projects most in any one week: his weeks differ, so being one out shows.
    const ids = await page.locator("[data-player]").evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.player));
    const best = (p: (typeof players)[number]) => Math.max(...(p.proj ?? [0]));
    const player = players.filter((p) => ids.includes(String(p.id))).sort((a, b) => best(b) - best(a))[0];
    await page.locator(`[data-player="${player.id}"]`).click();
    for (const n of [first, first + 1, first + 2]) {
      const week = page.getByRole("dialog").locator("div", { has: page.getByText(`GW${built[n].id}`, { exact: true }) }).last();
      await expect(week).toContainText((player.proj?.[n] ?? 0).toFixed(1));
      for (const f of fixtures.filter((f) => f.event === built[n].id && [f.home, f.away].includes(player.team))) {
        await expect(week).toContainText(new RegExp(f.home === player.team ? f.away : f.home, "i"));
      }
    }
  });

  test(`just ${side} a deadline My team's best transfers go into the right gameweek`, async ({ page }) => {
    await clockAt(page, 0, side);
    await page.goto("/team");
    const heading = page.getByRole("heading", { name: `Best transfers for Gameweek ${built[first].id}`, exact: true });
    const section = page.locator("section", { has: heading });
    await section.getByRole("button", { name: "Add to plan" }).first().click();
    const planned = await page.evaluate(() => Object.keys(JSON.parse(window.localStorage.getItem("hightz.plan.v3")!).weeks));
    expect(planned).toEqual([String(built[first].id)]);
  });
}

test("bringing a plan up to date drops the gameweek whose deadline has passed", async ({ page }) => {
  await clockAt(page, 0, "before");
  await page.goto("/planner");
  await loaded(page);
  await page.evaluate((ids) => {
    const plan = JSON.parse(window.localStorage.getItem("hightz.plan.v3")!);
    plan.source.gameweek = 9;
    plan.weeks = Object.fromEntries(ids.map((id) => [id, { transfers: [], chip: null }]));
    window.localStorage.setItem("hightz.plan.v3", JSON.stringify(plan));
  }, [built[0].id, built[1].id]);

  await clockAt(page, 0, "after");
  await page.reload();
  await expect(page.getByText(/^Updated .*your plans for the weeks ahead are kept/)).toBeVisible();
  const kept = await page.evaluate(() => Object.keys(JSON.parse(window.localStorage.getItem("hightz.plan.v3")!).weeks));
  expect(kept).toEqual([String(built[1].id)]);
});

/** Change the open plan, as if it had been made that way before the first deadline, and come back after it. */
async function returnAfterDeadline(page: Page, change: Record<string, unknown>) {
  await page.evaluate((change) => {
    const plan = JSON.parse(window.localStorage.getItem("hightz.plan.v3")!);
    delete plan.rolledTo;
    window.localStorage.setItem("hightz.plan.v3", JSON.stringify({ ...plan, ...change }));
  }, change);
  await clockAt(page, 0, "after");
  await page.reload();
}

test("a chip left in a gameweek FPL has confirmed can still be played", async ({ page }) => {
  await clockAt(page, 0, "before");
  await page.goto("/planner");
  await loaded(page);
  await returnAfterDeadline(page, {
    source: { teamId: TEAM_ID, gameweek: built[0].id },
    freeTransfers: 2,
    weeks: { [built[0].id]: { transfers: [], chip: "freehit" } },
  });
  const freeHit = page.getByRole("button", { name: "Free Hit", exact: true });
  const free = page.getByLabel("Free transfers this gameweek");
  await expect(free).toHaveValue("2");
  await weeks(page).nth(1).click();
  await freeHit.click();
  await expect(freeHit).toHaveAttribute("aria-pressed", "true");
  await expect(weeks(page).nth(2)).toContainText("/3 FT");
});

test("a gameweek FPL has yet to confirm carries on as planned, and is counted once", async ({ page }) => {
  await clockAt(page, 0, "before");
  await page.goto("/planner");
  await loaded(page);
  const squad = await page.locator("[data-player]").evaluateAll((all) => all.map((el) => Number((el as HTMLElement).dataset.player)));
  const out = players.find((p) => p.id === squad[1])!;
  const signing = players
    .filter((p) => p.position === out.position && !squad.includes(p.id))
    .sort((a, b) => a.price - b.price)[0];

  await returnAfterDeadline(page, {
    source: { teamId: TEAM_ID, gameweek: built[0].id - 1 },
    freeTransfers: 1,
    bank: 20,
    weeks: { [built[0].id]: { transfers: [{ out: out.id, in: signing.id }], chip: null } },
  });
  const free = page.getByLabel("Free transfers this gameweek");
  const check = async () => {
    await expect(page.locator(`[data-player="${signing.id}"]`)).toBeVisible();
    await expect(page.locator(`[data-player="${out.id}"]`)).toHaveCount(0);
    await expect(free).toHaveValue("1");
  };
  await check();
  // Any edit saves the plan as it now stands.
  await page.getByRole("button", { name: "Optimise", exact: true }).click();
  await expect(page.getByText(/^Optimised GW/)).toBeVisible();
  await page.reload();
  await check();

  // My team's suggestions start from the same squad.
  await page.goto("/team");
  const section = page.locator("section", { has: page.getByRole("heading", { name: /^Best transfers/ }) });
  await expect(section).toContainText("1 free transfer ·");
  await expect(section).toContainText(`£${(20 + out.price - signing.price).toFixed(1)}m in the bank`);
});

test("a planner left open over a deadline stays on the gameweek being viewed", async ({ page }) => {
  await clockAt(page, 0, "before");
  await page.goto("/planner");
  await loaded(page);
  await weeks(page).nth(2).click();
  await clockAt(page, 0, "after");
  await page.getByRole("button", { name: "Optimise" }).click();
  await expect(weeks(page)).toHaveCount(built.length - 1);
  await expect(weeks(page).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(weeks(page).nth(1)).toContainText(`GW${built[2].id}`);
});

test("both pages survive every deadline having passed", async ({ page }) => {
  await clockAt(page, built.length - 1, "after");
  await page.goto("/planner");
  await expect(weeks(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: "Mini-leagues" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Best transfers/ })).toHaveCount(0);
});
