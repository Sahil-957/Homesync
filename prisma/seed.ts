/**
 * Fills an empty local database with six months of invented household data.
 * It uses the app's own services, so every total, balance and stock level is real.
 */
import "dotenv/config";
import { hashPassword } from "better-auth/crypto";
import { addDays, addMonths, daysInMonth, eachDay, isoWeekday, monthEnd, monthOf, monthStart, shiftMonth, startOfWeek, todayISO, toISO } from "@/lib/dates";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import * as bills from "@/server/services/bills";
import { budgetSchema, setBudget } from "@/server/services/budgets";
import { createDocument } from "@/server/services/documents";
import { createExpense, expenseSchema } from "@/server/services/expenses";
import { acceptInvite, createHousehold } from "@/server/services/households";
import * as inventory from "@/server/services/inventory";
import { createInvite } from "@/server/services/invites";
import * as maintenance from "@/server/services/maintenance";
import * as meals from "@/server/services/meals";
import { runAutomation } from "@/server/services/notifications";
import { ownExpenseSchema, saveOwnExpense } from "@/server/services/own-expenses";
import { createPurchase, purchaseSchema } from "@/server/services/purchases";
import * as rent from "@/server/services/rent";
import { createSettlement, getBalances, settlementSchema } from "@/server/services/settlements";
import * as kitchen from "@/server/services/kitchen";
import * as shopping from "@/server/services/shopping";
import * as staff from "@/server/services/staff";
import { seedHouse } from "./seed-house";

const PASSWORD = "homesync-demo";
const PEOPLE = [
  { name: "Arjun Mehta", display: "Arjun", email: "arjun@example.com" },
  { name: "Rohan Mehta", display: "Rohan", email: "rohan@example.com" },
];

const today = todayISO();
const thisMonth = monthOf(today);
const rupees = (n: number) => String(Math.round(n * 100) / 100);

/** Repeatable variety, so every seeded database looks the same. */
let state = 42;
const random = () => {
  state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
  return state / 2_147_483_648;
};
const vary = (base: number, spread: number) => base * (1 + (random() - 0.5) * 2 * spread);

async function assertSafe() {
  const { hostname } = new URL(process.env.DATABASE_URL ?? "");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  if (process.env.NODE_ENV === "production" || !local) {
    throw new Error("Demo data only goes into a local development database. Nothing was changed.");
  }
  if (await db.user.count()) {
    throw new Error("This database already has accounts, so demo data was not added. Run “npm run db:reset” to start over with demo data.");
  }
}

async function addUser({ name, email }: (typeof PEOPLE)[number]) {
  const user = await db.user.create({ data: { name, email, emailVerified: true } });
  await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: await hashPassword(PASSWORD) } });
  return user.id;
}

/** A small but valid one-page PDF. */
function pdf(lines: string[]): File {
  const text = lines.map((line, i) => `BT /F1 ${i ? 12 : 18} Tf 60 ${760 - i * 28} Td (${line.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new File([body], "document.pdf", { type: "application/pdf" });
}

async function main() {
  await assertSafe();

  // ── People ──
  const a = await createHousehold(await addUser(PEOPLE[0]), { name: "Lakeview 402", displayName: PEOPLE[0].display, address: "Flat 402, Lakeview Residency, Pune" });
  const b = await acceptInvite(await addUser(PEOPLE[1]), (await createInvite(a)).token, PEOPLE[1].display);
  const who = (n: number): Ctx => (n % 2 === 0 ? a : b);
  const categories = await db.category.findMany({ where: { householdId: a.householdId } });
  const category = (kind: "EXPENSE" | "INVENTORY", key: string) => categories.find((c) => c.kind === kind && c.systemKey === key)!.id;
  const locations = await db.inventoryLocation.findMany({ where: { householdId: a.householdId } });
  const location = (name: string) => locations.find((l) => l.name === name)?.id;
  const shared = { scope: "SHARED", type: "EQUAL", shares: [{ memberId: a.memberId, value: "" }, { memberId: b.memberId, value: "" }] };

  // ── Rent and recurring bills ──
  const start = `${shiftMonth(thisMonth, -5)}-01`;
  const home = await rent.saveRentRecord(a, undefined, rent.rentSchema.parse({
    propertyName: "Flat 402, Lakeview Residency", landlordName: "S. Kulkarni", landlordContact: "+91 98000 00001", monthlyRent: "32000",
    startDate: start, endDate: addDays(addMonths(start, 11), -1), firstDueDate: `${shiftMonth(thisMonth, -5)}-05`, notes: "Two months’ notice. Society maintenance is included.",
  }));
  for (const member of [a, b]) {
    await rent.addDeposit(member, rent.depositSchema.parse({ rentRecordId: home.id, memberId: member.memberId, direction: "PAID", amount: "50000", date: start }));
  }
  const schedules: [string, string, string, string, string, string][] = [
    ["ELECTRICITY", "Electricity", "City Power", "ELECTRICITY", "2100", "18"],
    ["INTERNET", "Wi-Fi", "FibreNet", "INTERNET", "943", "10"],
    ["WATER", "Water", "Society office", "WATER", "350", "12"],
    ["SUBSCRIPTION", "Streaming plan", "", "SUBSCRIPTION", "649", "22"],
  ];
  for (const [type, name, provider, key, estimatedAmount, day] of schedules) {
    await bills.createSchedule(a, bills.scheduleSchema.parse({ type, name, provider: provider || undefined, categoryId: category("EXPENSE", key), frequency: "MONTHLY", estimatedAmount, firstDueDate: `${shiftMonth(thisMonth, -5)}-${day}` }));
  }
  const due = await db.billPayment.findMany({ where: { householdId: a.householdId }, orderBy: { dueDate: "asc" } });
  let meter = 4120;
  for (const [i, bill] of due.entries()) {
    const dueDate = toISO(bill.dueDate);
    // Leave the latest few unpaid, so there is something to do.
    if (dueDate > addDays(today, -4)) continue;
    let amount = bill.amount.toString();
    if (bill.type === "ELECTRICITY") {
      const units = Math.round(vary(230, 0.3));
      amount = rupees(units * 8.4 + 180);
      await bills.updateBill(a, bill.id, bills.billSchema.parse({ type: "ELECTRICITY", title: bill.title, amount, dueDate, billDate: addDays(dueDate, -12), previousReading: String(meter), currentReading: String(meter + units) }));
      meter += units;
    }
    const payer = bill.type === "RENT" ? who(dueDate.slice(5, 7) === "01" ? 0 : Number(dueDate.slice(5, 7))) : who(i);
    const paidDate = addDays(dueDate, i % 9 === 0 ? 2 : -Math.floor(random() * 4));
    await bills.payBill(payer, bill.id, bills.payBillSchema.parse({ amount, paidDate: paidDate > today ? today : paidDate, paidById: payer.memberId, paymentMethod: bill.type === "RENT" ? "BANK_TRANSFER" : "UPI", split: shared }));
  }

  // ── Inventory ──
  type Product = { key: string; name: string; cat: string; unit: string; price: number; buy: number; min?: number; opening?: number; brand?: string; at?: string; expiryDays?: number };
  const products: Product[] = [
    { key: "rice", name: "Basmati rice", cat: "GRAINS", unit: "KG", price: 118, buy: 5, min: 2, opening: 3, at: "Kitchen shelf" },
    { key: "atta", name: "Wheat flour", cat: "GRAINS", unit: "KG", price: 48, buy: 5, min: 2, opening: 2, at: "Kitchen shelf" },
    { key: "toor", name: "Toor dal", cat: "PULSES", unit: "KG", price: 162, buy: 1, min: 1, opening: 1, at: "Kitchen shelf" },
    { key: "moong", name: "Moong dal", cat: "PULSES", unit: "KG", price: 128, buy: 1, min: 0.5, opening: 0.5, at: "Kitchen shelf" },
    { key: "oil", name: "Sunflower oil", cat: "OILS", unit: "L", price: 146, buy: 2, min: 1, opening: 1, at: "Kitchen shelf" },
    { key: "turmeric", name: "Turmeric powder", cat: "SPICES", unit: "G", price: 0.32, buy: 200, min: 50, opening: 150, at: "Kitchen shelf" },
    { key: "masala", name: "Garam masala", cat: "SPICES", unit: "G", price: 0.9, buy: 100, min: 30, opening: 80, at: "Kitchen shelf" },
    { key: "onion", name: "Onions", cat: "VEGETABLES", unit: "KG", price: 34, buy: 2, min: 1, at: "Kitchen shelf" },
    { key: "potato", name: "Potatoes", cat: "VEGETABLES", unit: "KG", price: 28, buy: 2, min: 1, at: "Kitchen shelf" },
    { key: "tomato", name: "Tomatoes", cat: "VEGETABLES", unit: "KG", price: 42, buy: 1, min: 0.5, at: "Refrigerator" },
    { key: "banana", name: "Bananas", cat: "FRUITS", unit: "PCS", price: 5, buy: 12, min: 4 },
    { key: "milk", name: "Milk", cat: "DAIRY", unit: "L", price: 62, buy: 2, min: 1, at: "Refrigerator", expiryDays: 3 },
    { key: "curd", name: "Curd", cat: "DAIRY", unit: "G", price: 0.12, buy: 400, min: 200, at: "Refrigerator", expiryDays: 6 },
    { key: "paneer", name: "Paneer", cat: "DAIRY", unit: "G", price: 0.44, buy: 200, at: "Refrigerator", expiryDays: 8 },
    { key: "tea", name: "Tea", cat: "BEVERAGES", unit: "G", price: 0.58, buy: 250, min: 100, opening: 200, at: "Kitchen shelf" },
    { key: "biscuits", name: "Biscuits", cat: "SNACKS", unit: "PACK", price: 30, buy: 3, min: 2 },
    { key: "dish", name: "Dishwashing liquid", cat: "CLEANING", unit: "ML", price: 0.21, buy: 500, min: 200, opening: 500, at: "Utility area" },
    { key: "detergent", name: "Detergent", cat: "CLEANING", unit: "KG", price: 142, buy: 1, min: 0.5, opening: 1, at: "Utility area" },
    { key: "floor", name: "Floor cleaner", cat: "CLEANING", unit: "L", price: 198, buy: 1, min: 0.3, opening: 1, at: "Utility area" },
    { key: "bags", name: "Garbage bags", cat: "HOUSEHOLD", unit: "PCS", price: 3.2, buy: 30, min: 10, opening: 25, at: "Store cupboard" },
    { key: "soap", name: "Bath soap", cat: "BATHROOM", unit: "PCS", price: 38, buy: 4, min: 2, opening: 3, at: "Bathroom" },
    { key: "tissue", name: "Toilet paper", cat: "BATHROOM", unit: "ROLL", price: 32, buy: 6, min: 2, opening: 4, at: "Bathroom" },
  ];
  const item = new Map<string, string>();
  for (const p of products) {
    const { id } = await inventory.createItem(a, inventory.itemSchema.parse({
      name: p.name, unit: p.unit, categoryId: category("INVENTORY", p.cat), minStock: p.min === undefined ? undefined : String(p.min), reorderQuantity: String(p.buy),
      openingStock: p.opening === undefined ? undefined : String(p.opening), locationId: p.at && location(p.at),
    }));
    item.set(p.key, id);
  }

  const stores = [{ name: "FreshMart", factor: 1 }, { name: "Daily Basket", factor: 1.05 }, { name: "Corner Kirana", factor: 1.09 }];
  const fresh = ["onion", "potato", "tomato", "milk", "curd", "banana", "paneer"];
  const pantry = ["rice", "atta", "toor", "moong", "oil", "tea", "biscuits", "turmeric", "masala"];
  const supplies = ["dish", "detergent", "floor", "bags", "soap", "tissue"];
  let visit = 0;
  for (let day = addDays(start, 3); day < today; day = addDays(day, 6 + (visit % 3))) {
    const age = visit / 24;
    const keys = [...fresh.filter((_, i) => (i + visit) % 4 !== 0), ...pantry.filter((_, i) => (i + visit) % 4 === 0), ...(visit % 4 === 1 ? supplies.filter((_, i) => (i + visit) % 2 === 0) : [])];
    const store = stores[visit % 5 === 4 ? 2 : visit % 2];
    const buyer = who(visit);
    for (const key of keys) {
      const stock = Number((await db.inventoryStock.findUniqueOrThrow({ where: { itemId: item.get(key)! } })).quantity);
      const used = Math.floor(stock * (fresh.includes(key) ? 0.9 : 0.75) * 10) / 10;
      const whole = ["PCS", "PACK", "ROLL"].includes(products.find((x) => x.key === key)!.unit);
      const quantity = whole ? Math.floor(used) : used;
      if (quantity > 0) await inventory.changeStock(who(visit + 1), inventory.stockChangeSchema.parse({ itemId: item.get(key), kind: "CONSUMPTION", quantity: String(quantity), reason: "Used since the last shop" }));
    }
    const lines = keys.map((key) => {
      const p = products.find((x) => x.key === key)!;
      const swing = fresh.includes(key) ? 0.16 : 0.03;
      return {
        itemId: item.get(key), quantity: String(p.buy), unit: p.unit, totalPrice: rupees(Math.max(1, vary(p.price * p.buy * store.factor * (0.95 + age * 0.09), swing))),
        ...(p.expiryDays && { expiryDate: addDays(day, p.expiryDays) }),
      };
    });
    await createPurchase(buyer, purchaseSchema.parse({
      storeName: store.name, date: day, purchasedById: buyer.memberId, paymentMethod: visit % 3 === 0 ? "CREDIT_CARD" : "UPI", split: shared, lines,
      ...(visit % 5 === 0 && { discount: "40" }), ...(store.name === "Daily Basket" && { extraCharges: "25" }),
    }));
    visit += 1;
  }
  // Bring stock down to what a kitchen would really hold today.
  const left: Record<string, string> = { rice: "3.2", atta: "1.4", toor: "0.8", moong: "0.9", oil: "1.6", turmeric: "240", masala: "110", onion: "1.5", potato: "2.2", tomato: "0.9", banana: "5", milk: "1.5", curd: "300", paneer: "200", tea: "180", biscuits: "2", dish: "350", detergent: "0.4", floor: "0.7", bags: "22", soap: "3", tissue: "5" };
  for (const [key, count] of Object.entries(left)) {
    const stock = Number((await db.inventoryStock.findUniqueOrThrow({ where: { itemId: item.get(key)! } })).quantity);
    const used = Math.round((stock - Number(count)) * 1000) / 1000;
    if (used > 0) await inventory.changeStock(who(key.length), inventory.stockChangeSchema.parse({ itemId: item.get(key), kind: "CONSUMPTION", quantity: String(used), reason: "Used this week" }));
    else if (used < 0) await inventory.changeStock(a, inventory.stockChangeSchema.parse({ itemId: item.get(key), kind: "ADJUSTMENT", quantity: count, reason: "Shelf count" }));
  }
  await inventory.changeStock(b, inventory.stockChangeSchema.parse({ itemId: item.get("tomato"), kind: "WASTAGE", quantity: "0.1", reason: "Went soft" }));

  // ── Other shared and personal spending ──
  const extras: [string, string, number, unknown?][] = [
    ["Autos to the market", "TRANSPORTATION", 180],
    ["Gas cylinder", "GAS", 1120],
    ["Balcony plants", "OTHER", 640],
    ["Mop and bucket", "CLEANING", 720],
    ["Dinner with cousins", "OTHER", 2350, { scope: "SHARED", type: "PERCENTAGE", shares: [{ memberId: a.memberId, value: "60" }, { memberId: b.memberId, value: "40" }] }],
    ["Curtains", "SUPPLIES", 1890],
    ["Phone cover for Rohan", "OTHER", 499, { scope: "INDIVIDUAL", ownerId: b.memberId }],
  ];
  for (let m = 5; m >= 0; m -= 1) {
    for (const [i, [title, key, amount, split]] of extras.entries()) {
      if ((i + m) % 2) continue;
      const date = `${shiftMonth(thisMonth, -m)}-${String(3 + i * 3).padStart(2, "0")}`;
      if (date > today) continue;
      const payer = title.includes("Rohan") ? a : who(i + m);
      await createExpense(payer, expenseSchema.parse({ title, amount: rupees(vary(amount, 0.12)), categoryId: category("EXPENSE", key), date, paidById: payer.memberId, paymentMethod: "UPI", split: split ?? shared }));
    }
  }
  const from = shiftMonth(thisMonth, -5);
  await setBudget(a, budgetSchema.parse({ month: from, amount: "52000" }));
  await setBudget(a, budgetSchema.parse({ month: from, categoryId: category("EXPENSE", "GROCERIES"), amount: "6500" }));
  await setBudget(a, budgetSchema.parse({ month: from, categoryId: category("EXPENSE", "ELECTRICITY"), amount: "2500" }));

  // ── Maid ──
  const maid = await staff.saveStaff(a, undefined, staff.staffSchema.parse({
    name: "Sunita", phone: "+91 98000 00002", monthlySalary: "6500", joiningDate: `${shiftMonth(thisMonth, -4)}-01`, salaryDueDay: 5,
    deductionMode: "PER_DAY", perDayBasis: "FIXED_30", paidLeavesAllowed: 2, deductLeaves: "on", weeklyOffDays: [7], cooks: "on",
  }));
  for (const day of eachDay(`${shiftMonth(thisMonth, -4)}-01`, addDays(today, -1))) {
    if (isoWeekday(day) === 7) continue;
    const roll = random();
    // Mostly both visits. Now and then a whole day off, or just the evening missed.
    const morning = roll < 0.04 ? "ABSENT" : roll < 0.08 ? "LEAVE" : "PRESENT";
    await staff.markAttendance(who(Number(day.slice(8))), { staffId: maid.id, date: day, visits: { MORNING: morning, EVENING: roll < 0.16 && morning === "PRESENT" ? "ABSENT" : morning }, notes: undefined });
  }
  for (let m = 4; m >= 1; m -= 1) {
    const month = shiftMonth(thisMonth, -m);
    const { outstanding } = await staff.getStaffMonth(a, maid.id, month);
    const payer = who(m);
    const date = `${shiftMonth(month, 1)}-04`;
    if (date > today) continue;
    // Last month is part-paid, so there is a balance to see.
    const amount = m === 1 ? 4000 : outstanding / 100;
    await staff.paySalary(payer, staff.salaryPaymentSchema.parse({ staffId: maid.id, month, amount: rupees(amount), date, paidById: payer.memberId, paymentMethod: "CASH", split: shared }));
    if (m > 1) await staff.setPeriodFinal(a, maid.id, month, true);
  }

  // ── Meals ──
  const g = (key: string, quantity: string, unit: string) => ({ itemId: item.get(key), quantity, unit });
  const dishes = {
    poha: { name: "Poha", instructions: "Light on oil", ingredients: [g("onion", "150", "G"), g("potato", "200", "G"), g("turmeric", "3", "G"), g("oil", "20", "ML")] },
    dal: { name: "Dal tadka", instructions: "Medium spicy", ingredients: [g("toor", "200", "G"), g("onion", "150", "G"), g("tomato", "150", "G"), g("oil", "25", "ML"), g("turmeric", "4", "G")] },
    rice: { name: "Steamed rice", ingredients: [g("rice", "300", "G")] },
    roti: { name: "Rotis", instructions: "Eight, no ghee", ingredients: [g("atta", "300", "G")] },
    aloo: { name: "Aloo gobi", ingredients: [g("potato", "400", "G"), g("onion", "100", "G"), g("masala", "5", "G"), g("oil", "25", "ML")] },
    paneer: { name: "Paneer masala", ingredients: [g("paneer", "200", "G"), g("onion", "200", "G"), g("tomato", "250", "G"), g("masala", "8", "G"), g("oil", "30", "ML")] },
    khichdi: { name: "Khichdi with curd", ingredients: [g("rice", "200", "G"), g("moong", "150", "G"), g("curd", "200", "G")] },
    tea: { name: "Tea and biscuits", ingredients: [g("tea", "10", "G"), g("milk", "300", "ML"), g("biscuits", "1", "PACK")] },
  };
  const plan: [string, (keyof typeof dishes)[]][][] = [
    [["BREAKFAST", ["poha"]], ["DINNER", ["dal", "rice"]]],
    [["LUNCH", ["aloo", "roti"]], ["DINNER", ["khichdi"]]],
    [["BREAKFAST", ["poha"]], ["DINNER", ["paneer", "roti"]]],
    [["LUNCH", ["dal", "rice"]], ["SNACKS", ["tea"]]],
    [["DINNER", ["aloo", "roti"]], ["SNACKS", ["tea"]]],
    [["BREAKFAST", ["poha"]], ["LUNCH", ["dal", "rice"]], ["DINNER", ["khichdi"]]],
    [["LUNCH", ["paneer", "roti"]], ["SNACKS", ["tea"]]],
  ];
  const monday = startOfWeek(today);
  for (let i = 0; i < 14; i += 1) {
    const date = addDays(monday, i);
    for (const [mealType, names] of plan[i % 7]) {
      const chosen = names.map((n) => dishes[n]);
      const { id } = await meals.saveMeal(a, undefined, meals.mealSchema.parse({ date, mealType, dishes: chosen, specialInstructions: mealType === "DINNER" && i % 7 === 2 ? "Guests tonight, two extra portions" : undefined }));
      // Yesterday and the day before were cooked.
      if (date < today && date >= addDays(today, -2)) await meals.confirmMeal(b, meals.consumeSchema.parse({ id, items: chosen.flatMap((d) => d.ingredients), allowNegative: true }));
    }
  }

  await seedHouse({ a, b, staffId: maid.id, today, shared });

  // ── Shopping, maintenance, appliances and documents ──
  const { listId } = await shopping.addLowStock(a);
  await shopping.addListItem(b, shopping.listItemSchema.parse({ listId, name: "Birthday candles", quantity: "1", unit: "PACK" }));
  await kitchen.recordBuy(b, kitchen.buySchema.parse({ itemIds: [], extra: "milk, eggs, bread, coriander", amount: "268", date: addDays(today, -1), paidById: b.memberId, paymentMethod: "UPI", split: { scope: "SHARED", type: "EQUAL", shares: [a, b].map((m) => ({ memberId: m.memberId, value: "" })) } }), today);
  await kitchen.changeNeeds(a, { add: "chicken, onion 2 kg, green chilli", drop: [] });

  // ── Each person's own spending, which only they see ──
  const spend = async (member: Ctx, rows: [number, string, string, string, string?][]) => {
    for (const [back, kind, amount, note, trip] of rows) await saveOwnExpense(member, undefined, ownExpenseSchema.parse({ date: addDays(today, -back), kind, amount, note, trip }), today);
  };
  await spend(a, [
    [0, "TRANSPORT", "85", "Auto to the office"], [0, "FOOD", "240", "Lunch with Neha"], [1, "TRANSPORT", "500", "Petrol"], [3, "PHONE", "299", "Phone recharge"], [6, "HEALTH", "1200", "Gym"],
    [24, "TRIP", "4850", "Flight", "Goa"], [23, "TRIP", "3600", "Hotel, two nights", "Goa"], [23, "FOOD", "1420", "Dinner at the beach", "Goa"], [22, "TRANSPORT", "900", "Scooter", "Goa"],
    [40, "SHOPPING", "1899", "Shoes"], [47, "GIFTS", "750", "Birthday present"],
  ]);
  await spend(b, [[2, "FUN", "450", "Cinema"], [5, "TRANSPORT", "320", "Cab"]]);

  const washer = await maintenance.saveAsset(a, undefined, maintenance.assetSchema.parse({ name: "Washing machine", brand: "AquaSpin", model: "AS-700", serialNumber: "AS7-20418", purchaseDate: addMonths(start, -8), purchasePrice: "24990", warrantyExpiry: addDays(today, 20) }));
  await maintenance.saveAsset(a, undefined, maintenance.assetSchema.parse({ name: "Refrigerator", brand: "Polar", model: "P-260", purchaseDate: addMonths(start, -8), purchasePrice: "28500", warrantyExpiry: addMonths(today, 9) }));
  const task = (input: Record<string, unknown>) => maintenance.saveTask(a, undefined, maintenance.taskSchema.parse(input));
  await task({ title: "Kitchen tap is leaking", category: "PLUMBING", priority: "HIGH", expectedDate: addDays(today, 1), assignedToId: b.memberId, vendor: "Joshi Plumbing", vendorContact: "+91 98000 00003", estimatedCost: "600" });
  await task({ title: "Paint the balcony railing", category: "PAINTING", priority: "LOW", expectedDate: addDays(today, 24), assignedToId: a.memberId });
  const service = await task({ title: "Washing machine drum cleaning", category: "APPLIANCE", priority: "MEDIUM", assetId: washer.id, vendor: "AquaSpin service", estimatedCost: "800" });
  await maintenance.addTaskCost(b, maintenance.taskCostSchema.parse({ taskId: service.id, amount: "850", date: addDays(today, -33), paidById: b.memberId, paymentMethod: "UPI", split: shared }));
  await maintenance.setTaskStatus(b, service.id, "COMPLETED");
  const fan = await task({ title: "Bedroom fan regulator", category: "ELECTRICAL", priority: "MEDIUM" });
  await maintenance.addTaskCost(a, maintenance.taskCostSchema.parse({ taskId: fan.id, amount: "420", date: addDays(today, -64), paidById: a.memberId, paymentMethod: "CASH", split: shared }));
  await maintenance.setTaskStatus(a, fan.id, "COMPLETED");

  await createDocument(a, pdf(["Leave and licence agreement", "Demo document. Not a real agreement.", "Flat 402, Lakeview Residency, Pune"]), { name: "Rent agreement", category: "RENT_AGREEMENT" }, { rentRecordId: home.id });
  await createDocument(b, pdf(["Warranty card", "Demo document.", "Washing machine AS-700"]), { name: "Washing machine warranty", category: "APPLIANCE_WARRANTY" }, { assetId: washer.id });

  // ── Settle up at the end of an earlier month ──
  const [transfer] = (await getBalances(a)).transfers;
  if (transfer && transfer.amount > 100_000) {
    const payer = transfer.fromId === a.memberId ? a : b;
    await createSettlement(payer, settlementSchema.parse({ fromId: transfer.fromId, toId: transfer.toId, amount: String(Math.floor(transfer.amount / 100 / 500) * 250), date: monthEnd(shiftMonth(thisMonth, -1)) > today ? today : monthEnd(shiftMonth(thisMonth, -1)), paymentMethod: "UPI", notes: "Part settlement" }));
  }
  await runAutomation(a.householdId);

  console.log(`Demo household ready for ${monthStart(from)} to ${today} (${daysInMonth(thisMonth)}-day month).`);
  console.log(`Sign in as ${PEOPLE[0].email} or ${PEOPLE[1].email} with the password ${PASSWORD}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
