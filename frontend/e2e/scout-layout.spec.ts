import { SCOUT_BANDS } from "../content/copy";
import { expect, test } from "./fixtures";

/**
 * The Scout's ranked rows have to fit the space they are given, which is not
 * the window: the sidebar and the lead card take their share first. 1024 to 1219
 * and 1280 to 1395 broke; 1196 is a 1211px window less its scrollbar.
 */
const WIDTHS = [375, 768, 1024, 1100, 1196, 1211, 1219, 1220, 1280, 1350, 1425, 1440];

/** Below this the reason is a sliver rather than a line of text. */
const MIN_TEXT_WIDTH = 140;

for (const width of WIDTHS) {
  test(`scout rows stay readable at ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "sets its own viewport");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/scout");

    for (const { title } of Object.values(SCOUT_BANDS)) {
      const rows = page.getByRole("heading", { name: title }).locator("xpath=../..").locator("ol > li");
      expect(await rows.count(), title).toBeGreaterThan(0);

      const problems = await rows.evaluateAll((items, minimum) =>
        items.flatMap((item) => {
          const name = item.querySelector("h3")!;
          const text = name.parentElement!.parentElement!;
          const reason = text.querySelector("p")!;
          const who = name.textContent;
          const found: string[] = [];

          const link = name.querySelector("a")!;
          if (link.scrollWidth > link.clientWidth + 1) found.push(`${who}: name is cut off`);
          const { width } = reason.getBoundingClientRect();
          if (width < minimum) found.push(`${who}: reason column is ${Math.round(width)}px`);

          // Fixture boxes, when a row shows them, must not sit on the words.
          const boxes = [...item.firstElementChild!.querySelectorAll("span[title^='GW']")]
            .map((box) => box.getBoundingClientRect())
            .filter((box) => box.width > 0);
          const range = document.createRange();
          range.selectNodeContents(text);
          const covered = [...range.getClientRects()].some((line) =>
            boxes.some(
              (box) =>
                line.left < box.right - 1 &&
                line.right > box.left + 1 &&
                line.top < box.bottom - 1 &&
                line.bottom > box.top + 1,
            ),
          );
          if (covered) found.push(`${who}: fixtures overlap the text`);
          return found;
        }),
        MIN_TEXT_WIDTH,
      );

      expect(problems, title).toEqual([]);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "horizontal scroll").toBeLessThanOrEqual(0);
  });
}
