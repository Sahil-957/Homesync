import { expect, test } from "@playwright/test";
import { createHome, ownAddress } from "./helpers";

const PAGES = ["dashboard", "expenses", "settlements", "budgets", "bills", "bills?view=recurring", "rent", "kitchen", "kitchen?open=add", "kitchen?open=bought", "kitchen?open=earlier", "kitchen?month=2026-01", "my-expenses", "my-expenses?open=mine", "my-expenses?month=2026-01", "my-expenses?trip=Goa", "inventory", "inventory?group=history", "purchases", "purchases/new", "prices", "shopping", "meals", "electricity", "deliveries", "chores", "contacts", "maid", "maid?day=tomorrow", "maintenance", "maintenance?view=appliances", "documents", "documents?view=removed", "reports", "reports?view=grocery", "reports?view=utility", "reports?view=household", "notifications", "notifications?view=activity", "settings"];

test.describe.configure({ mode: "parallel" });

/** A brand-new household has no data, which is when pages most often break. */
for (const [name, viewport] of [["desktop", { width: 1280, height: 860 }], ["phone", { width: 360, height: 740 }]] as const) {
  test(`every page works for a new household on ${name}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ viewport, ...ownAddress() });
    const page = await context.newPage();
    const problems: string[] = [];
    page.on("console", (m) => m.type() === "error" && problems.push(`${page.url()}: ${m.text()}`));
    page.on("pageerror", (e) => problems.push(`${page.url()}: ${e.message}`));
    await createHome(page, "Asha", "New home");
    for (const path of PAGES) {
      const response = await page.goto(`/${path}`, { waitUntil: "load" });
      expect(response?.status(), path).toBe(200);
      // An open dialog hides the page behind it, heading included.
      await expect(path.includes("?open=") ? page.getByRole("dialog") : page.getByRole("heading", { level: 1 }), path).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(1);
    }
    expect(problems).toEqual([]);
    await context.close();
  });
}
