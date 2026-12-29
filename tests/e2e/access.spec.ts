import { expect, test } from "@playwright/test";
import { addExpense, createHome, dialog, ownAddress, PASSWORD, pdf } from "./helpers";

const PAGES = ["dashboard", "expenses", "settlements", "budgets", "bills", "rent", "inventory", "purchases", "purchases/new", "prices", "shopping", "meals", "electricity", "deliveries", "chores", "contacts", "maid", "rent/receipt/3f0c9a52-0a55-4c2f-9f0e-0f4d6c9c1a11", "maintenance", "documents", "reports", "notifications", "settings"];

test("signed-out visitors only reach the sign-in page", async ({ page, request }) => {
  // Visits every page, on a server that has only just started.
  test.setTimeout(240_000);
  for (const path of PAGES) {
    await page.goto(`/${path}`);
    await expect(page).toHaveURL(/\/login$/);
  }
  expect((await request.get("/api/reports/export?type=expenses&from=2026-01-01&to=2026-12-31")).status()).toBe(401);
  expect((await request.get("/api/files/3f0c9a52-0a55-4c2f-9f0e-0f4d6c9c1a11")).status()).toBe(401);
  expect((await request.get("/api/files/local?token=forged.signature")).status()).toBe(403);
  expect((await request.get("/api/cron/daily")).status()).toBe(401);
  expect((await request.get("/api/cron/daily", { headers: { authorization: "Bearer e2e-cron-secret" } })).status()).toBe(200);
});

test("one household cannot open another’s records, even with the exact address", async ({ browser }, info) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ ...info.project.use, ...ownAddress() })));
  const [owner, stranger] = await Promise.all(contexts.map((c) => c.newPage()));
  await Promise.all([createHome(owner, "Owner", "Home one"), createHome(stranger, "Stranger", "Home two")]);

  await addExpense(owner, "Secret expense", "750", "Other");
  await expect(dialog(owner)).toBeHidden();
  await owner.goto("/inventory?open=item");
  await dialog(owner).getByLabel("Name").fill("Secret rice");
  await dialog(owner).getByLabel("Category").selectOption({ label: "Rice and grains" });
  await dialog(owner).getByRole("button", { name: "Add item" }).click();
  await owner.getByRole("link", { name: /Secret rice/ }).click();
  await owner.waitForURL(/\/inventory\/[0-9a-f-]{36}$/);
  const item = new URL(owner.url()).pathname;
  await owner.goto("/documents?open=document");
  await dialog(owner).locator("input[type=file]").setInputFiles({ name: "secret.pdf", mimeType: "application/pdf", buffer: pdf() });
  await dialog(owner).getByLabel("Name").fill("Secret file");
  await dialog(owner).getByRole("button", { name: "Upload" }).click();
  await owner.getByRole("button", { name: /Secret file/ }).click();
  const file = await owner.getByRole("link", { name: /Download/ }).getAttribute("href");
  expect((await owner.request.get(file!)).status()).toBe(200);

  await stranger.goto(item);
  await expect(stranger.getByText("Secret rice")).toHaveCount(0);
  expect((await stranger.request.get(file!)).status()).toBe(404);
  await stranger.goto("/expenses");
  await expect(stranger.getByText("Secret expense")).toHaveCount(0);
  await stranger.goto("/documents");
  await expect(stranger.getByText("Secret file")).toHaveCount(0);
  await Promise.all(contexts.map((c) => c.close()));
});

test("wrong passwords are refused, then slowed down", async ({ browser }, info) => {
  const context = await browser.newContext({ ...info.project.use, ...ownAddress() });
  const page = await context.newPage();
  const email = await createHome(page, "Asha", "Home");
  await context.clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /password/i })).toBeVisible();
  const attempts = [];
  for (let i = 0; i < 9; i += 1) attempts.push((await page.request.post("/api/auth/sign-in/email", { data: { email, password: "guess-number-x" }, headers: { origin: new URL(page.url()).origin } })).status());
  expect(attempts).toContain(429);
  await context.close();
});

test("a used invite link does not work again", async ({ browser }, info) => {
  const owner = await browser.newContext({ ...info.project.use, ...ownAddress() });
  const page = await owner.newPage();
  await createHome(page, "Asha", "Invite home");
  await page.goto("/settings");
  await page.getByRole("button", { name: "Create invite link" }).click();
  const link = await page.getByRole("textbox", { name: "Invite link" }).inputValue();
  const guest = await browser.newContext({ ...info.project.use, ...ownAddress() });
  const first = await guest.newPage();
  await first.goto(link);
  await first.getByLabel("Your name").fill("Bala");
  await first.getByLabel("Email").fill(`${Date.now()}@example.test`);
  await first.getByLabel("Password").fill(PASSWORD);
  await first.getByRole("button", { name: "Create account" }).click();
  await first.getByRole("button", { name: "Join household" }).click();
  await first.waitForURL("**/dashboard");
  await expect(first.getByText("Invite home").first()).toBeVisible();
  const late = await browser.newContext({ ...info.project.use, ...ownAddress() });
  const second = await late.newPage();
  await second.goto(link);
  await expect(second.getByText(/expired|already|used/i).first()).toBeVisible();
  await Promise.all([owner, guest, late].map((c) => c.close()));
});

test("pages carry strict security headers", async ({ request }) => {
  const headers = (await request.get("/login")).headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(headers["content-security-policy"]).not.toContain("unsafe-eval");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-powered-by"]).toBeUndefined();
});
