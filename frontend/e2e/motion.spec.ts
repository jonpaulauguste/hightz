import { expect, test } from "./fixtures";

/*
 * The motion rules from DESIGN.md, checked in a real browser: one short fade
 * when the page changes, nothing else. These exist because earlier versions
 * (a browser View Transition, row staggers, table re-sort flights, a sliding
 * toggle fill) each looked broken at full speed.
 */

declare global {
  interface Window {
    __pageAnimations: Array<{ path: string; duration: number }>;
    __viewTransitions: number;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__pageAnimations = [];
    window.__viewTransitions = 0;
    const start = document.startViewTransition?.bind(document);
    if (start) {
      document.startViewTransition = ((...args: Parameters<typeof start>) => {
        window.__viewTransitions++;
        return start(...args);
      }) as typeof document.startViewTransition;
    }
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (this.hasAttribute("data-page")) {
        const duration = typeof options === "number" ? options : Number(options?.duration ?? 0);
        window.__pageAnimations.push({ path: location.pathname, duration });
      }
      return animate.call(this, keyframes, options);
    };
  });
});

test("the first page load does not animate", async ({ page }) => {
  await page.goto("/luck");
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__pageAnimations)).toEqual([]);
});

test("navigating fades the new page in once, with no view transition", async ({ page, isMobile }) => {
  await page.goto("/luck");
  if (isMobile) await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.locator('#site-nav a[href="/fixtures"]').click();
  await expect(page).toHaveURL(/\/fixtures$/);
  await page.waitForTimeout(400);

  expect(await page.evaluate(() => window.__pageAnimations)).toEqual([
    { path: "/fixtures", duration: 180 },
  ]);
  expect(await page.evaluate(() => window.__viewTransitions)).toBe(0);

  // Nothing left behind once it has finished.
  const style = await page
    .locator("[data-page]")
    .evaluate((el) => ({ opacity: getComputedStyle(el).opacity, transform: getComputedStyle(el).transform, running: el.getAnimations().length }));
  expect(style).toEqual({ opacity: "1", transform: "none", running: 0 });
});

test("re-sorting a table and switching a toggle start no animations", async ({ page }) => {
  await page.goto("/fixtures");
  await page.getByRole("button", { name: "Hardest" }).click();
  await page.getByRole("button", { name: "8", exact: true }).click();
  // Colour transitions on the buttons are the intended feedback; anything
  // else running in the page (an animation, a moving row) is not.
  const running = await page.evaluate(
    () =>
      document.getAnimations().filter((a) => {
        if (a instanceof CSSTransition) return false;
        const target = (a.effect as KeyframeEffect | null)?.target;
        return target instanceof Element && target.closest("main") !== null;
      }).length,
  );
  expect(running).toBe(0);
});
