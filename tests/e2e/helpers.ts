import { randomUUID } from "node:crypto";
import { type Browser, type BrowserContext, type Page } from "@playwright/test";

export const PASSWORD = "a-long-test-password";
export const newEmail = () => `${randomUUID()}@example.test`;

/** Creates an account through the sign-up form. */
export async function signUp(page: Page, name: string): Promise<string> {
  const email = newEmail();
  await page.goto("/register");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  return email;
}

export async function createHome(page: Page, name: string, household: string): Promise<string> {
  const email = await signUp(page, name);
  await page.waitForURL("**/onboarding");
  await page.getByLabel("Household name").fill(household);
  await page.getByRole("button", { name: /create/i }).click();
  await page.waitForURL("**/dashboard");
  return email;
}

/** Two members, each in their own browser session, joined through a real invite link. */
export async function twoMembers(browser: Browser, options = {}): Promise<{ a: Page; b: Page; contexts: BrowserContext[]; email: string }> {
  const contexts = [await browser.newContext({ ...options, ...ownAddress() }), await browser.newContext({ ...options, ...ownAddress() })];
  const [a, b] = await Promise.all(contexts.map((c) => c.newPage()));
  const email = await createHome(a, "Asha", "Test home");
  await a.goto("/settings");
  await a.getByRole("button", { name: "Create invite link" }).click();
  const link = await a.getByRole("textbox", { name: "Invite link" }).inputValue();
  await b.goto(link);
  await b.getByLabel("Your name").fill("Bala");
  await b.getByLabel("Email").fill(newEmail());
  await b.getByLabel("Password").fill(PASSWORD);
  await b.getByRole("button", { name: "Create account" }).click();
  await b.waitForURL("**/onboarding");
  await b.getByRole("button", { name: /join/i }).click();
  await b.waitForURL("**/dashboard");
  return { a, b, contexts, email };
}

/** Sign-ups are limited per address, so each test session arrives from its own. */
export const ownAddress = () => ({ extraHTTPHeaders: { "x-forwarded-for": `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}` } });

export const dialog = (page: Page) => page.getByRole("dialog").last();

export async function addExpense(page: Page, title: string, amount: string, category = "Groceries") {
  await page.goto("/expenses?open=expense");
  const form = dialog(page);
  await form.getByLabel("Amount", { exact: true }).fill(amount);
  await form.getByLabel("What was it for?").fill(title);
  await form.getByLabel("Category").selectOption({ label: category });
  await form.getByRole("button", { name: "Add expense" }).click();
}

export function pdf(text = "Test document"): Buffer {
  return Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n% ${text}\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
}
