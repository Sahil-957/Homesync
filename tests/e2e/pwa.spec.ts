import { expect, test } from "@playwright/test";
import { createHome, ownAddress } from "./helpers";

test("the app can be installed", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.status()).toBe(200);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: "HomeSync", display: "standalone", start_url: "/dashboard" });
  for (const icon of manifest.icons) {
    const image = await request.get(icon.src);
    expect(image.headers()["content-type"], icon.src).toBe("image/png");
  }
  expect((await request.get("/sw.js")).status()).toBe(200);
});

test("without a connection it says so, and keeps no household data on the device", async ({ browser }) => {
  const context = await browser.newContext(ownAddress());
  const page = await context.newPage();
  await createHome(page, "Asha", "Private home");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.goto("/expenses");
  await context.setOffline(true);
  await page.goto("/dashboard");
  await expect(page.getByText(/offline/i).first()).toBeVisible();
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat());
  expect(cached.sort()).toEqual(["/icons/icon-192.png", "/offline.html"]);
  await context.setOffline(false);
  await page.goto("/dashboard");
  await expect(page.getByText("Private home").first()).toBeVisible();
  await context.close();
});
