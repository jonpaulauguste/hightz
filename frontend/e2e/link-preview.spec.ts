import { expect, test } from "./fixtures";

/** What LinkedIn and friends read when someone pastes a link. */
for (const route of ["/", "/scout"]) {
  test(`${route} carries a link preview`, async ({ page, request }) => {
    await page.goto(route);
    const meta = (selector: string) => page.locator(`meta[${selector}]`).getAttribute("content");

    expect(await meta('property="og:title"')).toBe(await page.title());
    expect(await meta('property="og:description"')).toBe(await meta('name="description"'));
    expect(await meta('property="og:site_name"')).toBe("Hightz");
    expect(await meta('property="og:image:width"')).toBe("1200");
    expect(await meta('property="og:image:height"')).toBe("630");
    expect(await meta('property="og:image:alt"')).toBeTruthy();
    expect(await meta('name="twitter:card"')).toBe("summary_large_image");

    // Crawlers need a whole address; the path is what this build has to serve.
    for (const selector of ['property="og:image"', 'name="twitter:image"']) {
      const url = new URL((await meta(selector))!);
      expect(url.protocol).toBe("https:");

      const image = await request.get(url.pathname + url.search);
      expect(image.status(), selector).toBe(200);
      expect(image.headers()["content-type"]).toBe("image/png");
      // A PNG's header holds its width and height at bytes 16 and 20.
      const bytes = await image.body();
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
    }
  });
}
