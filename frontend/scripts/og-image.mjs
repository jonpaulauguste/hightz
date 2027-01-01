// Draws app/opengraph-image.png, the preview shown when a link is shared.
//
// It borrows the running site's page, so the fonts and colour tokens are the
// real ones and nothing is downloaded. Run it only when the design or the
// words change:
//
//   npm run build && npm start          # in one terminal
//   node scripts/og-image.mjs           # in another
//
// BASE_URL and PW_CHROMIUM_PATH override the server and the browser.
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

const CARD = `
<div style="box-sizing:border-box;width:1200px;height:630px;padding:72px 80px;display:flex;flex-direction:column;background:var(--color-ink);color:var(--color-chalk);font-family:var(--font-archivo)">
  <div style="display:flex;align-items:baseline;gap:10px;font-weight:900;font-size:40px;letter-spacing:-0.03em">
    HIGHTZ<span style="width:12px;height:12px;background:var(--color-lime)"></span>
  </div>
  <div style="margin-top:auto;font-family:var(--font-jetbrains);font-weight:500;font-size:22px;letter-spacing:0.18em;text-transform:uppercase;color:var(--color-faint)">Fantasy Premier League</div>
  <div style="margin-top:24px;font-weight:900;font-size:92px;line-height:0.98;letter-spacing:-0.04em">Arranged so you<br>can read it.</div>
  <div style="margin-top:48px;padding-top:28px;border-top:1px solid var(--color-line-bright);display:flex;justify-content:space-between;font-family:var(--font-jetbrains);font-size:24px;color:var(--color-dim)">
    <span>Expected points</span><span>Captaincy</span><span>Planner</span><span>Price watch</span>
  </div>
</div>`;

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(process.env.BASE_URL ?? "http://localhost:3000");
await page.evaluate(async (card) => {
  document.body.className = "";
  document.body.style.margin = "0";
  document.body.innerHTML = card;
  await document.fonts.ready;
}, CARD);
await page.screenshot({ path: fileURLToPath(new URL("../app/opengraph-image.png", import.meta.url)) });
await browser.close();
