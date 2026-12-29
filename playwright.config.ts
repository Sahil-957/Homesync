import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const database = process.env.TEST_DATABASE_URL ?? "";
if (!/test/i.test(database ? new URL(database).pathname : "")) {
  throw new Error("Set TEST_DATABASE_URL to a database with “test” in its name. Browser tests write to it, and `npm run test:e2e` empties it first.");
}

/** Runs against a production build, in the browser already installed on this computer. */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  // The first request after a cold start is slow, more so with three browsers at once.
  expect: { timeout: 15_000 },
  workers: 3,
  fullyParallel: false,
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.E2E_BROWSER_CHANNEL ?? "chrome",
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 860 } } },
    { name: "phone", use: { ...devices["Pixel 7"], channel: process.env.E2E_BROWSER_CHANNEL ?? "chrome" }, testMatch: /(house|household|access)\.spec\.ts/ },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { DATABASE_URL: database, APP_URL: `http://localhost:${PORT}`, SIGNUP_MODE: "open", STORAGE_DRIVER: "local", STORAGE_LOCAL_DIR: ".local/test-uploads", CRON_SECRET: "e2e-cron-secret" },
  },
});
