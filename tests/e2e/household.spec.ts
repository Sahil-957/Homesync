import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { addExpense, dialog, pdf, twoMembers } from "./helpers";

/** One household lived in by two people, start to finish. Steps build on each other. */
test.describe.serial("two members share one household", () => {
  let a: Page, b: Page, contexts: BrowserContext[];

  test.beforeAll(async ({ browser }, info) => {
    ({ a, b, contexts } = await twoMembers(browser, info.project.use));
  });
  test.afterAll(async () => {
    await Promise.all((contexts ?? []).map((c) => c.close()));
  });

  test("an expense one adds is seen and owed by the other", async () => {
    await addExpense(a, "Curtains", "2000", "Household supplies");
    await expect(dialog(a)).toBeHidden();
    await b.goto("/dashboard");
    await expect(b.getByText("₹1,000").first()).toBeVisible();
    await b.goto("/expenses");
    await expect(b.getByText("Curtains")).toBeVisible();
  });

  test("an identical expense asks before saving twice", async () => {
    await addExpense(a, "Curtains", "2000", "Household supplies");
    await expect(a.getByText("Is this a duplicate?")).toBeVisible();
    await a.getByRole("button", { name: "Go back" }).click();
    await a.goto("/expenses");
    await expect(a.getByText("Curtains")).toHaveCount(1);
  });

  test("required fields explain themselves", async () => {
    await a.goto("/expenses?open=expense");
    const form = dialog(a);
    await form.getByRole("button", { name: "Add expense" }).click();
    await expect(form.locator("[aria-invalid=true]").first()).toBeVisible();
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(a.getByRole("dialog")).toHaveCount(0);
  });

  test("settling up clears the balance without adding an expense", async () => {
    await b.goto("/settlements");
    await b.getByRole("button", { name: "Settle up" }).click();
    await expect(dialog(b).getByLabel("Amount", { exact: true })).toHaveValue("1000");
    await dialog(b).getByRole("button", { name: "Record settlement" }).click();
    await expect(b.getByText("All settled up")).toBeVisible();
    await a.goto("/settlements");
    await expect(a.getByText("All settled up")).toBeVisible();
    await a.goto("/expenses");
    await expect(a.getByText("1 expense", { exact: true })).toBeVisible();
  });

  test("a grocery bill updates stock, prices and one expense", async () => {
    await a.goto("/purchases/new");
    await a.getByLabel("Store").fill("FreshMart");
    await a.getByLabel("Product for item 1").click();
    await a.getByPlaceholder("Search items").fill("Basmati rice");
    await a.getByText("Add “Basmati rice” as a new item").click();
    await a.getByLabel("Quantity").fill("5");
    await a.getByLabel("Price per kg").fill("120");
    await expect(a.getByRole("textbox", { name: "Total", exact: true })).toHaveValue("600");
    await a.getByRole("button", { name: "Save purchase" }).click();
    await a.waitForURL(/\/purchases\/[0-9a-f-]{36}$/);

    await b.goto("/inventory");
    await expect(b.getByRole("link", { name: /Basmati rice.*5 kg/ })).toBeVisible();
    await b.goto("/expenses");
    await expect(b.getByText("Groceries from FreshMart")).toHaveCount(1);
    await b.goto("/prices");
    await expect(b.getByRole("row", { name: /Basmati rice.*₹120/ })).toBeVisible();
  });

  test("stock cannot go below zero by accident", async () => {
    await b.goto("/inventory?open=stock");
    await dialog(b).getByRole("combobox").click();
    await b.getByRole("option", { name: /Basmati rice/ }).click();
    await dialog(b).getByLabel(/Quantity/).fill("7");
    await dialog(b).getByRole("button", { name: "Update stock" }).click();
    await expect(b.getByText("This is more than you have recorded")).toBeVisible();
    await b.getByRole("button", { name: "Go back" }).click();
    await dialog(b).getByLabel(/Quantity/).fill("1");
    await dialog(b).getByRole("button", { name: "Update stock" }).click();
    await expect(b.getByRole("link", { name: /Basmati rice.*4 kg/ })).toBeVisible();
  });

  test("a meal finds what is missing and uses stock only once cooked", async () => {
    await a.goto("/meals");
    await a.getByRole("button", { name: /^Plan \d/ }).last().click();
    await dialog(a).getByLabel("Add a dish for dinner").fill("Pulao");
    await dialog(a).getByRole("button", { name: "Save" }).click();
    await a.getByRole("button", { name: /Pulao/ }).click();
    await dialog(a).getByRole("button", { name: "Edit" }).click();
    const plan = dialog(a);
    await plan.getByRole("button", { name: "Ingredient" }).click();
    await plan.getByRole("combobox", { name: "Ingredient" }).click();
    await a.getByRole("option", { name: /Basmati rice/ }).click();
    await plan.getByLabel("Quantity").fill("4.5");
    await plan.getByRole("button", { name: "Save meal" }).click();
    await expect(a.getByRole("dialog")).toHaveCount(1);
    await expect(dialog(a).getByText("Basmati rice 4.5 kg")).toBeVisible();
    await a.keyboard.press("Escape");
    await expect(a.getByText("Short 0.5 kg")).toBeVisible();
    await a.getByRole("button", { name: "Add missing to list" }).click();
    await expect(a.getByText("Missing ingredients are on your shopping list")).toBeVisible();

    await b.goto("/inventory");
    await expect(b.getByRole("link", { name: /Basmati rice.*4 kg/ })).toBeVisible();
    await b.goto("/meals");
    await b.getByRole("button", { name: /Pulao/ }).click();
    await b.getByRole("button", { name: "Cooked" }).click();
    await b.getByLabel("Basmati rice used").fill("1");
    await b.getByRole("button", { name: "Mark as cooked" }).click();
    await expect(b.getByRole("button", { name: /Pulao.*Cooked/ })).toBeVisible();
    await b.goto("/inventory");
    await expect(b.getByRole("link", { name: /Basmati rice.*3 kg/ })).toBeVisible();
  });

  test("a shopping list becomes a purchase", async () => {
    await a.goto("/shopping");
    await a.getByRole("link", { name: /0 of 1 done/ }).click();
    await a.getByRole("checkbox").check();
    await a.getByRole("link", { name: "Record purchase" }).click();
    await a.getByLabel("Store").fill("Corner Kirana");
    await a.getByRole("textbox", { name: "Total", exact: true }).fill("65");
    await a.getByRole("button", { name: "Save purchase" }).click();
    await a.waitForURL(/\/purchases\/[0-9a-f-]{36}$/);
    await a.goto("/shopping");
    await expect(a.getByRole("link", { name: /1 of 1 done.*Bought/ })).toBeVisible();
  });

  test("a bill is paid once and becomes an expense", async () => {
    await a.goto("/bills?open=bill");
    const form = dialog(a);
    await form.getByLabel("Name").fill("Power for December");
    await form.getByLabel("Previous reading").fill("100");
    await form.getByLabel("Current reading").fill("250");
    await expect(form.getByText("150 units used")).toBeVisible();
    await form.getByLabel("Amount", { exact: true }).fill("1200");
    await form.getByRole("button", { name: "Add bill" }).click();
    await expect(form).toBeHidden();
    await b.goto("/bills");
    await b.getByRole("button", { name: "Pay", exact: true }).click();
    await dialog(b).getByRole("button", { name: "Mark as paid" }).click();
    await expect(b.getByText("Nothing to pay")).toBeVisible();
    await a.goto("/expenses");
    await expect(a.getByText(/Power for December/)).toHaveCount(1);
  });

  test("maid attendance and salary", async () => {
    await a.goto("/maid");
    await a.getByRole("button", { name: "Add maid" }).click();
    await dialog(a).getByLabel("Name").fill("Sunita");
    await dialog(a).getByLabel("Monthly salary").fill("6000");
    await dialog(a).getByRole("button", { name: "Add", exact: true }).click();
    await expect(a.getByRole("heading", { name: "Sunita" })).toBeVisible();
    // One marks the morning, the other sees it and marks the evening.
    await a.getByRole("group", { name: "Morning attendance" }).getByRole("button", { name: "Present" }).click();
    await expect(a.getByText(/^½ present/)).toBeVisible();
    await b.goto("/dashboard");
    await expect(b.getByText("Morning present, evening not marked")).toBeVisible();
    await expect(b.getByRole("group", { name: "Morning attendance" }).getByRole("button", { name: "Present" })).toHaveAttribute("aria-pressed", "true");
    await b.getByRole("group", { name: "Evening attendance" }).getByRole("button", { name: "Absent" }).click();
    await expect(b.getByText("Morning present, evening absent")).toBeVisible();
    await a.reload();
    await expect(a.getByText(/^½ present · ½ absent/)).toBeVisible();
    // Corrected from the calendar.
    await a.getByRole("button", { name: /Morning present, evening absent/ }).click();
    await dialog(a).getByRole("radiogroup", { name: "Evening" }).getByRole("radio", { name: "Present" }).click();
    await dialog(a).getByRole("button", { name: "Save" }).click();
    await expect(a.getByText(/^1 present · 0 absent/)).toBeVisible();
    // Someone who comes once a day gets one row, and one tap marks the whole day.
    await a.reload();
    await a.getByRole("button", { name: "Edit details" }).click();
    await dialog(a).getByLabel("Visits each day").selectOption({ label: "Once" });
    await dialog(a).getByRole("button", { name: "Save changes" }).click();
    const day = a.getByRole("group", { name: "Attendance", exact: true });
    await expect(day.getByRole("button", { name: "Present" })).toHaveAttribute("aria-pressed", "true");
    await day.getByRole("button", { name: "Absent" }).click();
    await expect(a.getByText(/^0 present · 1 absent/)).toBeVisible();
    await a.reload();
    await a.getByRole("button", { name: "Pay salary" }).click();
    await dialog(a).getByRole("button", { name: "Record payment" }).click();
    await expect(a.getByText("Salary paid and expense added")).toBeVisible();
    await expect(a.getByRole("button", { name: "Pay salary" })).toHaveCount(0);
  });

  test("maintenance from task to cost to done", async () => {
    await b.goto("/maintenance?open=task");
    await dialog(b).getByLabel("What needs doing?").fill("Fix the tap");
    await dialog(b).getByRole("button", { name: "Add task" }).click();
    await b.getByRole("button", { name: /Fix the tap/ }).click();
    await b.getByRole("button", { name: "Add cost" }).click();
    await dialog(b).getByLabel("Amount paid").fill("400");
    await dialog(b).getByRole("button", { name: "Add cost" }).click();
    await expect(b.getByText("Cost and expense added")).toBeVisible();
    await b.getByRole("button", { name: "Complete" }).click();
    await expect(b.getByText("Task completed")).toBeVisible();
    await expect(b.getByRole("dialog")).toHaveCount(0);
    await b.getByRole("button", { name: /Fix the tap.*Completed/ }).click();
    await expect(dialog(b).getByRole("button", { name: "Reopen" })).toBeVisible();
    await a.goto("/maintenance");
    await expect(a.getByRole("button", { name: /Fix the tap.*₹400.*Completed/ })).toBeVisible();
  });

  test("a document is private, versioned and downloadable", async () => {
    await a.goto("/documents?open=document");
    const form = dialog(a);
    await form.locator("input[type=file]").setInputFiles({ name: "agreement.pdf", mimeType: "application/pdf", buffer: pdf("one") });
    await form.getByLabel("Name").fill("Rent agreement");
    await form.getByRole("button", { name: "Upload" }).click();
    await expect(form).toBeHidden();

    await b.goto("/documents");
    await b.getByRole("button", { name: /Rent agreement/ }).click();
    await b.getByRole("button", { name: "New version" }).click();
    await dialog(b).locator("input[type=file]").setInputFiles({ name: "signed.pdf", mimeType: "application/pdf", buffer: pdf("two") });
    await dialog(b).getByRole("button", { name: "Upload" }).click();
    await expect(b.getByText("2 versions").first()).toBeVisible();
    const href = await b.getByRole("link", { name: "Download version 2" }).getAttribute("href");
    const file = await b.request.get(href!);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-disposition"]).toContain("attachment");
    expect((await file.body()).toString()).toContain("two");
  });

  test("a file that is not what it claims to be is refused", async () => {
    await a.goto("/documents?open=document");
    const form = dialog(a);
    await form.locator("input[type=file]").setInputFiles({ name: "photo.pdf", mimeType: "application/pdf", buffer: Buffer.from("<script>alert(1)</script>") });
    await form.getByLabel("Name").fill("Not a PDF");
    await form.getByRole("button", { name: "Upload" }).click();
    await expect(form.getByText(/is not a PDF/).first()).toBeVisible();
  });

  test("removing an expense asks first and gives the money back to the balance", async () => {
    await addExpense(b, "Wrong entry", "500", "Other");
    await expect(dialog(b)).toBeHidden();
    await b.getByRole("button", { name: /Wrong entry/ }).click();
    await b.getByRole("button", { name: "Remove" }).click();
    await b.getByRole("alertdialog").getByRole("button", { name: /remove/i }).click();
    await expect(b.getByText("Wrong entry")).toHaveCount(0);
    await b.goto("/expenses?show=removed");
    await expect(b.getByText("Wrong entry")).toBeVisible();
  });

  test("reports show the real totals and export them", async () => {
    await a.goto("/reports?period=month");
    // 2000 + 600 + 65 + 1200 + 6000 (or part of a month) + 400, so read it from the page and compare with the export.
    const total = await a.getByText("Shared spending").first().locator("xpath=following-sibling::dd[1]").innerText();
    const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
    const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
    const csv = await (await a.request.get(`/api/reports/export?type=expenses&from=${month}-01&to=${month}-${lastDay}`)).text();
    // Titles that contain a comma are quoted, so split outside quotes only.
    const amounts = csv.split("\r\n").slice(1).filter(Boolean).map((line) => Number(line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)[3]));
    const sum = amounts.reduce((x, y) => x + y, 0);
    expect(Number(total.replace(/[₹,]/g, ""))).toBeCloseTo(sum, 2);
    await b.goto("/notifications?view=activity");
    await expect(b.getByText(/Recorded a settlement/)).toBeVisible();
  });

  test("signing out ends the session", async () => {
    await b.getByRole("button", { name: "Your account" }).click();
    await b.getByRole("menuitem", { name: "Sign out" }).click();
    await b.waitForURL("**/login");
    await b.goto("/dashboard");
    await expect(b).toHaveURL(/\/login$/);
  });
});
