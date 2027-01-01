import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { dialog, twoMembers } from "./helpers";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Running the home: meter, maid, deliveries, chores, contacts and rent. Steps build on each other. */
test.describe.serial("two members run the house together", () => {
  let a: Page, b: Page, contexts: BrowserContext[];

  test.beforeAll(async ({ browser }, info) => {
    ({ a, b, contexts } = await twoMembers(browser, info.project.use));
  });
  test.afterAll(async () => {
    await Promise.all((contexts ?? []).map((c) => c.close()));
  });

  test("the first screen lists what to set up, and forgets what is done", async () => {
    await a.goto("/dashboard");
    await expect(a.getByRole("heading", { name: "Set up your home" })).toBeVisible();
    await a.getByRole("link", { name: /^Electricity Note the meter/ }).click();
    const form = dialog(a);
    await form.getByLabel("Number on the meter").fill("90");
    await form.getByLabel("Read on").fill(daysAgo(5));
    await form.getByRole("button", { name: "Save reading" }).click();
    await expect(form).toBeHidden();
    await a.goto("/dashboard");
    await expect(a.getByText("2 of 8 done")).toBeVisible();
    await a.getByRole("button", { name: "Hide", exact: true }).click();
    await expect(a.getByRole("heading", { name: "Set up your home" })).toHaveCount(0);
    await b.goto("/settings");
    await b.getByRole("button", { name: "Show it again" }).click();
    await expect(b.getByRole("button", { name: "Show it again" })).toHaveCount(0);
    await a.reload();
    await expect(a.getByRole("heading", { name: "Set up your home" })).toBeVisible();
  });

  test("the meter shows use each day and catches typing mistakes", async () => {
    await b.goto("/electricity?open=reading");
    const form = dialog(b);
    await form.getByLabel("Number on the meter").fill("40");
    await form.getByRole("button", { name: "Save reading" }).click();
    await expect(form.getByRole("alert")).toContainText("The meter showed 90 on");
    await form.getByLabel("Number on the meter").fill("1000");
    await form.getByRole("button", { name: "Save reading" }).click();
    await expect(b.getByText("That looks like a lot")).toBeVisible();
    await b.getByRole("button", { name: "Go back" }).click();
    await form.getByLabel("Number on the meter").fill("130");
    await form.getByRole("button", { name: "Save reading" }).click();
    await expect(form).toBeHidden();
    await expect(b.getByText(/^40 units/)).toBeVisible();
    await expect(b.getByText("8 a day", { exact: true })).toBeVisible();
    await b.getByRole("button", { name: "Set it" }).click();
    await dialog(b).getByLabel("Price of one unit").fill("8");
    await dialog(b).getByRole("button", { name: "Save" }).click();
    // 40 units in 5 days is 240 in 30.
    await expect(b.getByText("₹1,920")).toBeVisible();
  });

  test("the maid’s visit has its cooking and jobs, ticked by either", async () => {
    await a.goto("/maid?open=staff");
    await dialog(a).getByLabel("Name").fill("Sunita");
    await dialog(a).getByLabel("Monthly salary").fill("6000");
    await dialog(a).getByLabel("Visits each day").selectOption({ label: "Once" });
    await dialog(a).getByRole("button", { name: "Add", exact: true }).click();
    await a.getByRole("button", { name: "Add job" }).click();
    await dialog(a).getByRole("textbox", { name: "Job" }).fill("Water the plants");
    await dialog(a).getByRole("button", { name: "Add job" }).click();
    const visit = (page: Page) => page.getByRole("region", { name: "Visit" });
    await visit(a).getByRole("button", { name: /Choose dishes|Change/ }).click();
    await dialog(a).getByRole("button", { name: "Poha", exact: true }).click();
    await dialog(a).getByLabel("Add a dish for lunch").fill("Dal, Rice");
    await dialog(a).getByRole("button", { name: "Save" }).click();
    await expect(visit(a).getByRole("checkbox", { name: /Lunch.*Dal, Rice/ })).toBeVisible();
    const list = decodeURIComponent((await visit(a).getByRole("link", { name: /on WhatsApp/ }).getAttribute("href"))!);
    expect(list).toContain("• Breakfast: Poha");
    expect(list).toContain("• Water the plants");
    await visit(a).getByRole("checkbox", { name: "Water the plants" }).click();
    await expect(visit(a).getByText("1 of 1 done")).toBeVisible();
    await b.goto("/maid");
    await expect(visit(b).getByRole("checkbox", { name: "Water the plants" })).toBeChecked();
    await visit(b).getByRole("checkbox", { name: /Breakfast.*Poha/ }).click();
    await expect(visit(b).getByRole("checkbox", { name: /Breakfast.*Poha/ })).toBeChecked();
    // The tick shows at once, and the row unlocks when it is saved.
    await expect(visit(b).getByRole("checkbox", { name: /Breakfast.*Poha/ })).toBeEnabled();
    await a.goto("/meals");
    await expect(a.getByRole("button", { name: /Poha.*Cooked/ })).toBeVisible();
  });

  test("the kitchen list is tapped, bought with one total, and shared", async () => {
    const phone = (a.viewportSize()?.width ?? 1280) < 1024;
    await a.goto(phone ? "/kitchen?open=add" : "/kitchen");
    const pick = phone ? dialog(a) : a.getByRole("main");
    await pick.getByRole("button", { name: "Milk", exact: true }).click();
    await pick.getByRole("button", { name: "Eggs", exact: true }).click();
    await pick.getByRole("button", { name: "Chicken", exact: true }).click();
    await pick.getByLabel("Type what you need").fill("2 kg onion, curry leaves");
    await pick.getByRole("button", { name: "Add", exact: true }).click();
    await expect(pick.getByRole("button", { name: "Onion", exact: true })).toHaveAttribute("aria-pressed", "true");
    await pick.getByRole("button", { name: "Chicken", exact: true }).click();
    await expect(pick.getByRole("button", { name: "Chicken", exact: true })).toHaveAttribute("aria-pressed", "false");
    if (phone) await pick.getByRole("button", { name: "Done, 4 to buy" }).click();
    await expect(a.getByText("4 things left")).toBeVisible();
    await expect(a.getByRole("img", { name: "Saving" })).toHaveCount(0);

    await b.goto("/kitchen");
    await expect(b.getByText("4 things left")).toBeVisible();
    await expect(b.getByRole("link", { name: "Send the list on WhatsApp" })).toHaveAttribute("href", /wa\.me\/\?text=.*Milk%2C%201%20L/);
    await b.getByRole("button", { name: "More Eggs" }).click();
    await expect(b.getByRole("group", { name: "How much Eggs" })).toContainText("18");
    for (const name of ["Milk", "Eggs", "Onion"]) await b.getByRole("checkbox", { name }).click();
    await expect(b.getByText("1 thing left")).toBeVisible();
    await b.getByRole("button", { name: "Bought", exact: true }).click();
    const form = dialog(b);
    await expect(form.getByRole("button", { name: /^Curry leaves/ })).toHaveAttribute("aria-pressed", "false");
    await form.getByLabel(/Anything else/).fill("bread");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByText("Enter a number.").first()).toBeVisible();
    await form.getByLabel("Total paid").fill("320");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(b.getByRole("dialog")).toHaveCount(0);
    await expect(b.getByText("Milk, Eggs, Onion and Bread")).toBeVisible();
    await expect(b.getByText(/^₹320 on groceries/)).toBeVisible();

    await a.goto("/expenses");
    await expect(a.getByText("Milk, Eggs, Onion and Bread")).toHaveCount(1);
    await a.goto("/dashboard");
    await expect(a.getByRole("link", { name: /Kitchen.*1 to buy.*Curry leaves/ })).toBeVisible();
    await a.goto("/kitchen");
    await a.getByRole("button", { name: /^Undo Milk/ }).click();
    await a.getByRole("button", { name: "Undo purchase" }).click();
    await expect(a.getByText("5 things left")).toBeVisible();
    await a.goto("/expenses");
    await expect(a.getByText("Milk, Eggs, Onion and Bread")).toHaveCount(0);
  });

  test("an earlier purchase is added with its date and found in its month", async () => {
    const date = daysAgo(45);
    await a.goto("/kitchen");
    await a.getByRole("button", { name: "Add an earlier purchase" }).click();
    const form = dialog(a);
    await expect(form.getByRole("button", { name: "Yesterday" })).toHaveAttribute("aria-pressed", "true");
    await form.getByLabel("What did you buy?").fill("fish, lemon 4");
    await form.getByLabel("Total paid").fill("610");
    await form.getByLabel("Bought on").fill(date);
    await form.getByRole("button", { name: "Save" }).click();
    await expect(a.getByRole("dialog")).toHaveCount(0);
    // It opens the month it was bought in, and the list is as it was.
    await expect(a).toHaveURL(new RegExp(`/kitchen\\?month=${date.slice(0, 7)}$`));
    await expect(a.getByText("Fish and Lemon")).toBeVisible();
    await expect(a.getByText("₹610 on groceries")).toBeVisible();
    await expect(a.getByText("5 things left")).toBeVisible();
    await a.goto("/kitchen");
    await expect(a.getByText("Fish and Lemon")).toHaveCount(0);
    await b.goto(`/kitchen?month=${date.slice(0, 7)}`);
    await b.getByRole("button", { name: "Undo Fish and Lemon" }).click();
    await expect(b.getByText("Your list does not change.")).toBeVisible();
    await b.getByRole("button", { name: "Undo purchase" }).click();
    await expect(b.getByText(/^No groceries in /)).toBeVisible();
  });

  test("own expenses stay private, by day and by trip", async () => {
    const add = async (fields: { amount: string; kind: string; note?: string; trip?: string; date?: string }) => {
      await a.goto("/my-expenses?open=mine");
      const form = dialog(a);
      await form.getByLabel("Amount").fill(fields.amount);
      await form.getByRole("radio", { name: fields.kind, exact: true }).click();
      if (fields.note) await form.getByLabel(/^Note/).fill(fields.note);
      if (fields.trip) await form.getByLabel(/^Part of a trip/).fill(fields.trip);
      if (fields.date) await form.getByLabel("Date", { exact: true }).fill(fields.date);
      await form.getByRole("button", { name: "Save" }).click();
      await expect(a.getByRole("dialog")).toHaveCount(0);
    };
    await a.goto("/my-expenses?open=mine");
    await dialog(a).getByLabel("Amount").fill("20");
    await dialog(a).getByRole("button", { name: "Save" }).click();
    await expect(dialog(a).getByText("Choose an option.").first()).toBeVisible();

    await add({ amount: "85", kind: "Transport", note: "Auto to the office" });
    await expect(a.getByRole("button", { name: /Auto to the office/ })).toContainText("₹85");
    const earlier = daysAgo(45);
    await add({ amount: "4800", kind: "Travel and stay", note: "Flight", trip: "Goa", date: earlier });
    await expect(a).toHaveURL(new RegExp(`/my-expenses\\?month=${earlier.slice(0, 7)}$`));
    await expect(a.getByRole("button", { name: /Flight/ })).toContainText("₹4,800");
    await add({ amount: "1200", kind: "Eating out", trip: "goa", date: daysAgo(44) });
    await a.goto("/my-expenses");
    await a.getByRole("link", { name: /^Goa.*₹6,000/ }).click();
    await expect(a.getByRole("heading", { name: "₹6,000 in all" })).toBeVisible();
    await a.getByRole("button", { name: /Eating out.*₹1,200/ }).click();
    await dialog(a).getByLabel("Amount").fill("1000");
    await dialog(a).getByRole("button", { name: "Save" }).click();
    await expect(a.getByRole("heading", { name: "₹5,800 in all" })).toBeVisible();
    await a.getByRole("button", { name: /Flight/ }).click();
    await dialog(a).getByRole("button", { name: "Delete" }).click();
    await a.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(a.getByRole("heading", { name: "₹1,000 in all" })).toBeVisible();

    await a.goto("/dashboard");
    await expect(a.getByRole("main").getByRole("link", { name: /^My expenses.*₹85/ })).toBeVisible();
    for (const path of ["/my-expenses", "/my-expenses?trip=Goa", "/expenses", "/dashboard", "/notifications?view=activity"]) {
      await b.goto(path);
      await expect(b.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(b.getByText(/Auto to the office|₹85\b|₹1,000/)).toHaveCount(0);
    }
  });

  test("milk is counted by the day and paid as one shared expense", async () => {
    await a.goto("/deliveries");
    await a.getByRole("button", { name: "Milk", exact: true }).click();
    await dialog(a).getByLabel("Price of one litre").fill("60");
    await dialog(a).getByLabel("Count from").fill(daysAgo(0));
    await dialog(a).getByRole("button", { name: "Add delivery" }).click();
    await expect(a.getByRole("button", { name: "Pay ₹60" })).toBeVisible();
    // The other saw that nothing came, then that two litres did.
    await b.goto("/dashboard");
    await b.getByRole("button", { name: "Milk did not come" }).click();
    await expect(b.getByText("Nothing came today")).toBeVisible();
    await b.getByRole("button", { name: "Milk did come" }).click();
    await expect(b.getByRole("button", { name: "Milk did not come" })).toBeVisible();
    await b.goto("/deliveries");
    await b.getByRole("button", { name: /, 1 litre$/ }).first().click();
    await dialog(b).getByRole("radio", { name: "A different amount" }).click();
    await dialog(b).getByLabel("How many litres?").fill("2");
    await dialog(b).getByRole("button", { name: "Save" }).click();
    await b.getByRole("button", { name: "Pay ₹120" }).click();
    await dialog(b).getByRole("button", { name: "Record payment" }).click();
    await expect(b.getByText("Paid and expense added")).toBeVisible();
    await a.goto("/expenses");
    await expect(a.getByText(/^Milk, /)).toHaveCount(1);
  });

  test("a chore passes from one to the other", async () => {
    await a.goto("/chores?open=chore");
    await dialog(a).getByLabel("What needs doing?").fill("Take out the garbage");
    await dialog(a).getByLabel("How often").selectOption({ label: "Every day" });
    await dialog(a).getByLabel("Who does it").selectOption({ label: "Take turns" });
    await dialog(a).getByLabel("Who goes first").selectOption({ label: "Asha" });
    await dialog(a).getByRole("button", { name: "Add chore" }).click();
    await expect(a.getByText(/Asha’s turn/)).toBeVisible();
    await a.goto("/dashboard");
    await a.getByRole("button", { name: "Mark Take out the garbage as done" }).click();
    await expect(a.getByRole("button", { name: "Mark Take out the garbage as done" })).toHaveCount(0);
    await b.goto("/chores");
    await expect(b.getByText(/Bala’s turn · every day · due .*tomorrow/)).toBeVisible();
    await b.getByRole("button", { name: "Undo" }).click();
    await expect(b.getByText(/Asha’s turn/)).toBeVisible();
  });

  test("a contact one saves can be called by the other", async () => {
    await a.goto("/contacts?open=contact");
    await dialog(a).getByLabel("What do they do?").fill("Electrician");
    await dialog(a).getByLabel("Name").fill("Imran");
    await dialog(a).getByLabel("Phone").fill("call me");
    await dialog(a).getByRole("button", { name: "Add contact" }).click();
    await expect(dialog(a).getByText(/Enter a phone number like/).first()).toBeVisible();
    await dialog(a).getByLabel("Phone").fill("98000 00006");
    await dialog(a).getByRole("button", { name: "Add contact" }).click();
    await expect(a.getByRole("dialog")).toHaveCount(0);
    await b.goto("/contacts");
    await expect(b.getByRole("link", { name: "Call Imran" })).toHaveAttribute("href", "tel:9800000006");
    await expect(b.getByRole("link", { name: "WhatsApp Imran" })).toHaveAttribute("href", "https://wa.me/919800000006");
  });

  test("rent is set up once, paid, and gives a receipt for each share", async () => {
    await a.goto("/rent?open=rent");
    const form = dialog(a);
    await form.getByLabel("Property").fill("Flat 402");
    await form.getByLabel("Monthly rent").fill("20000");
    await form.getByLabel("Landlord", { exact: false }).first().fill("Meera Rao");
    await form.getByRole("button", { name: "Set up rent" }).click();
    await expect(form).toBeHidden();
    await a.getByRole("button", { name: "Pay", exact: true }).first().click();
    await dialog(a).getByRole("button", { name: "Mark as paid" }).click();
    await expect(a.getByRole("dialog")).toHaveCount(0);
    await b.goto("/rent");
    await b.getByRole("link", { name: "Receipt" }).click();
    await expect(b.getByText(/Rupees twenty thousand only/)).toBeVisible();
    await b.getByLabel("Everyone, full rent").selectOption({ label: "Bala, ₹10,000" });
    await expect(b.getByText(/Rupees ten thousand only/)).toBeVisible();
  });
});
