import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

/*
 * The pitch on the lineups page, measured in a real browser for every fixture
 * in the export. Names and formations change every week, so these check what
 * must hold for any of them: eleven a side, all on the pitch, none touching.
 */

const WIDTHS = { desktop: [768, 1280, 1440], phone: [360, 412] };

async function fixtures(page: Page): Promise<string[]> {
  await page.goto("/lineups");
  const nav = page.getByRole("navigation", { name: "Fixtures", exact: true });
  return nav.locator("a").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
}

/** Every marker's drawn parts (photo and name), and the pitch they stand on. */
async function measure(page: Page) {
  return page.getByTestId("match-pitch").evaluate((pitch) => {
    const edge = pitch.getBoundingClientRect();
    const markers = [...pitch.querySelectorAll<HTMLElement>("[data-side] a")].map((link) => {
      // The photo, and the plate behind the name (one box per line of it).
      const [photo, name] = link.querySelectorAll(":scope > [aria-hidden]");
      const parts = [photo.getBoundingClientRect(), ...name.firstElementChild!.getClientRects()];
      return {
        side: link.closest<HTMLElement>("[data-side]")!.dataset.side!,
        line: link.closest("ul")!.getAttribute("aria-label")!,
        name: link.textContent!.split(",")[0],
        left: Math.min(...parts.map((r) => r.left)) - edge.left,
        right: Math.max(...parts.map((r) => r.right)) - edge.left,
        top: Math.min(...parts.map((r) => r.top)) - edge.top,
        bottom: Math.max(...parts.map((r) => r.bottom)) - edge.top,
      };
    });
    return { width: edge.width, height: edge.height, markers };
  });
}

type Measured = Awaited<ReturnType<typeof measure>>;

function problems({ width, height, markers }: Measured): string[] {
  const outside = markers
    .filter((m) => m.left < 0 || m.top < 0 || m.right > width || m.bottom > height)
    .map((m) => `${m.name} is off the pitch`);
  const touching = markers.flatMap((a, i) =>
    markers
      .slice(i + 1)
      .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
      .map((b) => `${a.name} overlaps ${b.name}`),
  );
  return [...outside, ...touching];
}

test("every fixture shows two elevens, all on the pitch and clear of each other", async ({ page, isMobile }) => {
  test.slow();
  const routes = await fixtures(page);
  for (const route of routes) {
    for (const width of isMobile ? WIDTHS.phone : WIDTHS.desktop) {
      // Loaded wide then narrowed, the sidebar stays open: the tightest case.
      await page.setViewportSize({ width: isMobile ? width : 1440, height: 900 });
      await page.goto(route);
      await page.setViewportSize({ width, height: 900 });
      const measured = await measure(page);
      const where = `${route} at ${width}px`;
      expect(measured.markers.filter((m) => m.side === "home"), where).toHaveLength(11);
      expect(measured.markers.filter((m) => m.side === "away"), where).toHaveLength(11);
      expect(problems(measured), where).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), where).toBeLessThanOrEqual(width);
    }
  }
});

test("a line of five fits across the pitch", async ({ page, isMobile }) => {
  test.slow();
  let found = false;
  for (const route of await fixtures(page)) {
    await page.goto(route);
    await page.setViewportSize({ width: isMobile ? 360 : 768, height: 900 });
    const measured = await measure(page);
    for (const side of ["home", "away"]) {
      const lines = Map.groupBy(measured.markers.filter((m) => m.side === side), (m) => m.line);
      for (const line of lines.values()) {
        if (line.length < 5) continue;
        found = true;
        expect(problems({ ...measured, markers: line }), route).toEqual([]);
      }
    }
  }
  test.skip(!found, "nobody lines up with five in a row this week");
});

test("each side is a named list, read line by line from the keeper", async ({ page, isMobile }) => {
  await page.goto("/lineups");
  const pitch = page.getByTestId("match-pitch");
  for (const side of ["home", "away"]) {
    const eleven = pitch.locator(`[data-side=${side}]`);
    await expect(eleven).toHaveAttribute("aria-label", /\S+, \d(-\d)+$/);
    const names = await eleven.locator("ul").evaluateAll((lines) => lines.map((line) => line.getAttribute("aria-label")));
    expect(names[0]).toBe("Goalkeeper");
    expect(names[1]).toBe("Defence");
    expect(names.at(-1)).toBe("Attack");

    // The lines spell the formation in the label.
    const counts = await eleven.locator("ul").evaluateAll((lines) => lines.map((line) => line.children.length));
    expect(await eleven.getAttribute("aria-label")).toMatch(new RegExp(`, ${counts.slice(1).join("-")}$`));
  }

  // Home's right-back is at the bottom, or at the left of a phone.
  const { markers } = await measure(page);
  const back = markers.filter((m) => m.side === "home" && m.line === "Defence");
  if (isMobile) expect(back[0].left).toBeLessThan(back.at(-1)!.left);
  else expect(back[0].top).toBeGreaterThan(back.at(-1)!.top);
});

test("a marker opens the player, and is big enough for a finger", async ({ page }) => {
  await page.goto("/lineups");
  const marker = page.getByTestId("match-pitch").locator("a").first();
  const box = (await marker.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  const href = await marker.getAttribute("href");
  await marker.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});
