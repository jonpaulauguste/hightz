import { dynamicRoutes } from "./dynamic";
import { expect, test } from "./fixtures";
import { LEAGUE_NAME, TEAM_ID, TEAM_NAME } from "./mocks";
import { REDIRECTS, ROUTES, SIDEBAR } from "./routes";

for (const route of ROUTES) {
  test(`renders ${route}`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
  });
}

test("renders a sample of each dynamic route", async ({ page }) => {
  for (const route of await dynamicRoutes(page)) {
    const response = await page.goto(route);
    expect(response?.status(), route).toBe(200);
    await expect(page.locator("h1").first(), route).toBeVisible();
  }
});

test("no page has more than one method section", async ({ page }) => {
  for (const route of ["/scout", "/luck", "/captain", "/ownership", "/rotations"]) {
    await page.goto(route);
    const methods = page.locator("details summary", { hasText: /How this works|How the odds are made/ });
    expect(await methods.count(), route).toBeLessThanOrEqual(1);
  }
});

test("every sidebar link is covered by the route list", async ({ page }) => {
  await page.goto("/");
  const hrefs = await page.locator("#site-nav nav a").evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")),
  );
  expect([...hrefs].sort()).toEqual([...SIDEBAR].sort());
});

for (const [from, to] of REDIRECTS) {
  test(`redirects ${from} to ${to}`, async ({ page }) => {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`${to}$`));
  });
}

test("an unknown address shows the 404 page", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Offside." })).toBeVisible();
});

test("view tabs switch views and mark the current one", async ({ page }) => {
  await page.goto("/players");
  const tabs = page.getByRole("navigation", { name: "Views" });
  await expect(tabs.getByRole("link", { name: "Table" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Leaders" }).click();
  await expect(page).toHaveURL(/\/players\/leaders$/);
  await expect(tabs.getByRole("link", { name: "Leaders" })).toHaveAttribute("aria-current", "page");
});

test('"How this works" opens', async ({ page }) => {
  await page.goto("/scout");
  const details = page.locator("details", { hasText: "How this works" });
  await expect(details).toHaveCount(1);
  await expect(details).not.toHaveAttribute("open");
  await details.locator("summary").click();
  await expect(details).toHaveAttribute("open");
});

test("My team shows a saved team and its league", async ({ page }) => {
  await page.addInitScript((id) => window.localStorage.setItem("hightz.teamId", JSON.stringify(id)), TEAM_ID);
  await page.goto("/team");
  await expect(page.getByRole("heading", { name: TEAM_NAME })).toBeVisible();
  await expect(page.getByRole("heading", { name: LEAGUE_NAME })).toBeVisible();
});

test.describe("phone drawer", () => {
  test.skip(({ isMobile }) => !isMobile, "the drawer only exists below md");

  test("is inert when closed, opens, and closes on navigation", async ({ page }) => {
    await page.goto("/fixtures");
    const drawer = page.locator("#site-nav");
    await expect(drawer).toHaveAttribute("inert", "");
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(drawer).not.toHaveAttribute("inert");
    await drawer.getByRole("link", { name: "Luck" }).click();
    await expect(page).toHaveURL(/\/luck$/);
    await expect(drawer).toHaveAttribute("inert", "");
  });
});
