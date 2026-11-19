import { defineConfig, devices } from "@playwright/test";

/**
 * Browser smoke and accessibility tests against a production build.
 *
 * Run `npm run build` first; the web server below only starts it. Tests never
 * touch the network: our own /api routes are answered with canned data and the
 * Premier League image host is blocked (e2e/fixtures.ts), so a slow or down
 * FPL API can never turn CI red.
 *
 * PW_CHROMIUM_PATH points at an already-installed Chromium where the bundled
 * one is not downloaded (a sandbox, say). CI installs its own and leaves it
 * unset.
 */
const ci = Boolean(process.env.CI);
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
const PORT = 3123;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  workers: 2,
  retries: ci ? 1 : 0,
  forbidOnly: ci,
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: ci ? "on-first-retry" : "off",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: !ci,
    timeout: 60_000,
  },
});
