import { beforeEach, describe, expect, it } from "vitest";
import { addDays, addMonths, monthStart, shiftMonth, startOfWeek, toDbDate } from "@/lib/dates";
import { db } from "@/server/db";
import * as bills from "@/server/services/bills";
import * as chores from "@/server/services/chores";
import * as contacts from "@/server/services/contacts";
import * as deliveries from "@/server/services/deliveries";
import * as electricity from "@/server/services/electricity";
import { setExpenseVoided } from "@/server/services/expenses";
import { getHouse, setSetupHidden } from "@/server/services/house";
import * as meals from "@/server/services/meals";
import { runAutomation } from "@/server/services/notifications";
import * as rent from "@/server/services/rent";
import { exportRows } from "@/server/services/reports";
import * as staff from "@/server/services/staff";
import { createWorld, equal, item, outcomes, thisMonth, today, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});
const split = () => equal(w.a.memberId, w.b.memberId);
const lastMonth = shiftMonth(thisMonth, -1);

describe("electricity", () => {
  const note = (date: string, reading: string, extra: Record<string, unknown> = {}) => electricity.saveMeterReading(w.b, electricity.meterSchema.parse({ date, reading, ...extra }));

  it("refuses readings that cannot be right, and explains typing mistakes", async () => {
    await note(addDays(today, -10), "1000");
    await note(today, "1080.5");
    await expect(note(addDays(today, 1), "1100")).rejects.toMatchObject({ code: "FUTURE_DATE" });
    await expect(note(addDays(today, -5), "999")).rejects.toMatchObject({ code: "LOWER_READING" });
    await expect(note(addDays(today, -5), "1081")).rejects.toMatchObject({ code: "HIGHER_READING" });
    await expect(note(today, "10805")).rejects.toMatchObject({ code: "BIG_JUMP" });
    await note(today, "10805", { allowJump: "on" });
    // Noting the same day again corrects it instead of adding a second line.
    await note(today, "1080.5");
    const { readings } = await electricity.getElectricity(w.a);
    expect(readings.map((r) => [r.reading, r.units, r.by])).toEqual([[108050, 8050, "Bala"], [100000, null, "Bala"]]);
    await note(today, "3", { newMeter: "on" });
    expect((await electricity.getElectricity(w.a)).readings[0]).toMatchObject({ reading: 300, units: null, newMeter: true });
  });

  it("estimates the next bill from the last one and the readings since", async () => {
    const bill = (dueDate: string, previousReading: string, currentReading: string, amount: string) =>
      bills.createBill(w.a, bills.billSchema.parse({ type: "ELECTRICITY", title: "Power", amount, dueDate, readingDate: dueDate, previousReading, currentReading }));
    await bill(addDays(today, -40), "0", "100", "700");
    await bill(addDays(today, -10), "100", "250", "1200");
    expect(await electricity.getElectricity(w.a)).toMatchObject({ measured: false, last: { units: 15000, days: 30 }, estimate: { projectedUnits: 15000 } });
    await note(today, "310");
    const now = await electricity.getElectricity(w.a);
    // 60 units in 10 days is 180 in 30 days, at last bill's ₹8 a unit.
    expect(now).toMatchObject({ measured: true, estimate: { units: 6000, days: 10, projectedUnits: 18000, projectedAmount: 144000 } });
    await electricity.saveElectricityRate(w.a, electricity.rateSchema.parse({ rate: "7", fixed: "100" }));
    expect((await electricity.getElectricity(w.a)).estimate).toMatchObject({ projectedAmount: 136000 });
    await expect(note(today, "240")).rejects.toMatchObject({ code: "LOWER_READING" });
    expect((await exportRows(w.a, "meter", { from: today, to: today }))[1].slice(1)).toEqual(["310", "", "Bala"]);
    await electricity.deleteMeterReading(w.a, now.readings[0].id);
    expect((await electricity.getElectricity(w.a)).measured).toBe(false);
  });
});

describe("deliveries", () => {
  const add = async (extra: Record<string, unknown> = {}) =>
    (await deliveries.saveDelivery(w.a, undefined, deliveries.deliverySchema.parse({ kind: "MILK", name: "Milk", unitName: "litre", quantity: "1", unitPrice: "60", startDate: `${lastMonth}-01`, ...extra }))).id;
  const mark = (deliveryId: string, from: string, quantity?: string, to?: string) => deliveries.setDeliveryDays(w.b, deliveries.deliveryDaysSchema.parse({ deliveryId, from, to, quantity }));
  const pay = (deliveryId: string, amount: string, extra: Record<string, unknown> = {}) =>
    deliveries.payDelivery(w.a, deliveries.deliveryPaymentSchema.parse({ deliveryId, month: lastMonth, amount, date: today, paidById: w.a.memberId, paymentMethod: "UPI", split: split(), ...extra }));
  const get = async (month = lastMonth) => (await deliveries.listDeliveries(w.a, month))[0];
  const days = new Date(Date.UTC(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5)), 0)).getUTCDate();

  it("charges for what came, day by day", async () => {
    const id = await add();
    expect((await get()).soFar).toEqual({ quantity: days * 1000, amount: days * 6000 });
    await mark(id, `${lastMonth}-05`, "0", `${lastMonth}-07`);
    await mark(id, `${lastMonth}-10`, "2.5");
    expect((await get()).soFar.amount).toBe((days - 3 + 1.5) * 6000);
    // Marking a day as usual again leaves nothing behind.
    await mark(id, `${lastMonth}-05`, undefined, `${lastMonth}-10`);
    expect((await get()).soFar.amount).toBe(days * 6000);
    expect(await db.deliveryEntry.count({ where: { deliveryId: id } })).toBe(0);
    await expect(mark(id, addDays(`${lastMonth}-01`, -1), "1")).rejects.toMatchObject({ code: "NOT_RUNNING" });
  });

  it("keeps old days at the old price when the price changes", async () => {
    const id = await add();
    const input = { kind: "MILK", name: "Milk", unitName: "litre", quantity: "1", unitPrice: "70", startDate: `${lastMonth}-01` };
    await deliveries.saveDelivery(w.a, id, deliveries.deliverySchema.parse({ ...input, from: `${lastMonth}-11` }));
    expect((await get()).soFar.amount).toBe(10 * 6000 + (days - 10) * 7000);
    // Saving again with nothing changed must not restate the price from today.
    await deliveries.saveDelivery(w.a, id, deliveries.deliverySchema.parse(input));
    expect((await get()).soFar.amount).toBe(10 * 6000 + (days - 10) * 7000);
    expect((await exportRows(w.a, "deliveries", { from: `${lastMonth}-10`, to: `${lastMonth}-11` })).slice(1).map((r) => r.slice(1))).toEqual([["Milk", "1", "litre", "60.00", "60.00"], ["Milk", "1", "litre", "70.00", "70.00"]]);
  });

  it("is paid once, as one shared expense that only the delivery page can undo", async () => {
    const id = await add();
    expect(await deliveries.listDeliveryDue(w.b)).toMatchObject([{ name: "Milk", month: lastMonth, left: days * 6000 }]);
    await expect(pay(id, String(days * 60 + 10))).rejects.toMatchObject({ code: "EXCESS_PAYMENT" });
    const key = crypto.randomUUID();
    const [one, two] = await Promise.all([pay(id, String(days * 60 - 4), { idempotencyKey: key }), pay(id, String(days * 60 - 4), { idempotencyKey: key })]);
    expect(one.id).toBe(two.id);
    // ₹4 short is rounding, so nothing is left to pay.
    expect(await deliveries.listDeliveryDue(w.b)).toEqual([]);
    await expect(pay(id, "4")).rejects.toMatchObject({ code: "ALREADY_PAID" });
    const row = await db.expense.findFirstOrThrow({ where: { householdId: w.a.householdId, source: "DELIVERY" } });
    expect(Number(row.amount)).toBe(days * 60 - 4);
    await expect(setExpenseVoided(w.a, row.id, true)).rejects.toMatchObject({ code: "LINKED_EXPENSE" });
    await expect(deliveries.deleteDelivery(w.a, id)).rejects.toMatchObject({ code: "HAS_PAYMENTS" });
    await deliveries.voidDeliveryPayment(w.a, one.id);
    expect((await db.expense.findUniqueOrThrow({ where: { id: row.id } })).voidedAt).not.toBeNull();
    expect((await get()).left).toBe(days * 6000);
    await expect(db.deliveryPayment.delete({ where: { id: one.id } })).rejects.toThrow();
  });

  it("does not pay the same month twice from two phones", async () => {
    const id = await add();
    expect(await outcomes([pay(id, String(days * 60)), pay(id, String(days * 60))])).toEqual({ ok: 1, codes: ["ALREADY_PAID"] });
  });

  it("counts things that come when asked, and stops when told", async () => {
    const id = await add({ kind: "WATER", name: "Water cans", unitName: "can", quantity: "0", unitPrice: "40" });
    expect((await get(thisMonth)).soFar.amount).toBe(0);
    await Promise.all([deliveries.addOneToday(w.a, id), deliveries.addOneToday(w.b, id)]);
    expect((await get(thisMonth)).today).toMatchObject({ usual: 0, quantity: 2000 });
    await deliveries.setDeliveryEnd(w.a, id, addDays(today, -1));
    await expect(deliveries.addOneToday(w.a, id)).rejects.toMatchObject({ code: "NOT_RUNNING" });
    await expect(deliveries.setDeliveryEnd(w.a, id, addDays(`${lastMonth}-01`, -1))).rejects.toMatchObject({ code: "BAD_DATES" });
    await deliveries.setDeliveryEnd(w.a, id, null);
    await deliveries.addOneToday(w.a, id);
    expect((await get(thisMonth)).soFar.amount).toBe(12000);
  });
});

describe("chores", () => {
  const add = async (extra: Record<string, unknown> = {}) => (await chores.saveChore(w.a, undefined, chores.choreSchema.parse({ title: "Garbage", frequency: "DAILY", nextDue: today, assignedToId: w.a.memberId, takeTurns: "on", ...extra }))).id;
  const get = async () => (await chores.listChores(w.a))[0];

  it("passes the turn on, once, however many people tap", async () => {
    const id = await add();
    expect(await outcomes([chores.completeChore(w.a, { id, due: today, doneById: undefined }), chores.completeChore(w.b, { id, due: today, doneById: undefined })])).toEqual({ ok: 1, codes: ["ALREADY_DONE"] });
    expect(await db.choreLog.count({ where: { choreId: id } })).toBe(1);
    await chores.undoChore(w.a, id);
    expect(await get()).toMatchObject({ nextDue: today, due: true, assignedTo: { name: "Asha" }, last: null });
    await chores.completeChore(w.a, { id, due: today, doneById: undefined });
    expect(await get()).toMatchObject({ nextDue: addDays(today, 1), due: false, assignedTo: { name: "Bala" }, last: { by: "Asha" } });
    expect((await chores.choreHistory(w.b)).counts.get(w.a.memberId)).toBe(1);
  });

  it("lets one tick for the other, and gives the turn to whoever did not do it", async () => {
    const id = await add();
    await chores.completeChore(w.a, { id, due: today, doneById: w.b.memberId });
    expect(await get()).toMatchObject({ assignedTo: { name: "Asha" }, last: { by: "Bala" } });
    expect((await exportRows(w.a, "chores", { from: today, to: today }))[1].slice(1)).toEqual(["Garbage", expect.any(String), "Bala"]);
  });

  it("finishes a one-time chore, and brings it back on undo", async () => {
    const id = await add({ frequency: "ONCE", takeTurns: undefined });
    await chores.completeChore(w.b, { id, due: today, doneById: undefined });
    expect(await chores.listChores(w.a)).toEqual([]);
    await chores.undoChore(w.b, id);
    expect(await get()).toMatchObject({ title: "Garbage", due: true });
    await expect(chores.undoChore(w.b, id)).rejects.toMatchObject({ code: "NOT_DONE" });
  });
});

describe("the maid's jobs and the cooking plan", () => {
  const plan = (date: string, day: Record<string, string[]>) => meals.planDay(w.a, meals.dayPlanSchema.parse({ date, meals: day }));
  const names = async (date: string) => Object.fromEntries((await meals.listMeals(w.a, date, date)).map((m) => [m.mealType, m.dishes.map((d) => d.name)]));

  it("ticks a job for one visit on one day", async () => {
    const { id: staffId } = await staff.saveStaff(w.a, undefined, staff.staffSchema.parse({ name: "Sunita", monthlySalary: "6000", joiningDate: `${lastMonth}-01`, salaryDueDay: "5", deductionMode: "NONE", cooks: "on" }));
    const { id: dutyId } = await staff.saveDuty(w.a, undefined, staff.dutySchema.parse({ staffId, title: "Wash dishes", visits: ["EVENING", "MORNING"] }));
    const tick = (date: string, done = true) => staff.setDutyDone(w.b, { dutyId, date, visit: "MORNING", done });
    await Promise.all([tick(today), tick(today)]);
    expect(await staff.listDuties(w.a, today)).toMatchObject([{ visits: ["MORNING", "EVENING"], onToday: true, done: ["MORNING"] }]);
    await expect(tick(addDays(today, 1))).rejects.toMatchObject({ code: "FUTURE_DATE" });
    await tick(today, false);
    expect((await staff.listDuties(w.a, today))[0].done).toEqual([]);
    await staff.removeDuty(w.a, dutyId);
    expect(await staff.listDuties(w.a, today)).toEqual([]);
  });

  it("plans a day by name, keeps known recipes, and leaves cooked meals alone", async () => {
    const rice = await item(w, "Rice");
    await meals.saveMeal(w.a, undefined, meals.mealSchema.parse({ date: addDays(today, -1), mealType: "LUNCH", dishes: [{ name: "Pulao", instructions: "Less salt", ingredients: [{ itemId: rice, quantity: "0.3", unit: "KG" }] }] }));
    await plan(today, { BREAKFAST: ["Poha", "poha", "Tea"], DINNER: ["pulao"] });
    expect(await names(today)).toEqual({ BREAKFAST: ["Poha", "Tea"], DINNER: ["Pulao"] });
    const dinner = (await meals.listMeals(w.a, today, today)).find((m) => m.mealType === "DINNER")!;
    expect(dinner.dishes[0]).toMatchObject({ instructions: "Less salt", ingredients: [{ itemId: rice, quantity: 300 }] });
    await meals.confirmMeal(w.b, { id: dinner.id, items: [], allowNegative: false });
    await plan(today, { BREAKFAST: [], LUNCH: ["Dal"], DINNER: [] });
    expect(await names(today)).toEqual({ LUNCH: ["Dal"], DINNER: ["Pulao"] });
    expect((await meals.listDishIdeas(w.a)).LUNCH.slice(0, 2).sort()).toEqual(["Dal", "Pulao"]);
  });

  it("repeats last week without touching what is already planned", async () => {
    const monday = addDays(startOfWeek(today), 7);
    await expect(meals.repeatLastWeek(w.a, monday)).rejects.toMatchObject({ code: "NOTHING_TO_COPY" });
    await plan(addDays(monday, -7), { LUNCH: ["Dal"], DINNER: ["Khichdi"] });
    await plan(addDays(monday, -2), { LUNCH: ["Rajma"] });
    await plan(monday, { DINNER: ["Pizza"] });
    expect(await meals.repeatLastWeek(w.b, monday)).toEqual({ count: 2 });
    expect([await names(monday), await names(addDays(monday, 5))]).toEqual([{ LUNCH: ["Dal"], DINNER: ["Pizza"] }, { LUNCH: ["Rajma"] }]);
    await expect(meals.repeatLastWeek(w.b, monday)).rejects.toMatchObject({ code: "NOTHING_TO_COPY" });
  });
});

describe("rent", () => {
  it("shows the year month by month and a receipt with each person’s share", async () => {
    const start = addMonths(monthStart(thisMonth), -2);
    await rent.saveRentRecord(w.a, undefined, rent.rentSchema.parse({ propertyName: "Flat 402", landlordName: "Meera Rao", monthlyRent: "32000", startDate: start, firstDueDate: start }));
    const rows = await db.billPayment.findMany({ where: { householdId: w.a.householdId, type: "RENT" }, orderBy: { dueDate: "asc" } });
    await expect(rent.getRentReceipt(w.a, rows[0].id)).resolves.toBeNull();
    await bills.payBill(w.a, rows[0].id, bills.payBillSchema.parse({ amount: "32000", paidDate: start, paidById: w.b.memberId, paymentMethod: "UPI", split: split() }));
    const year = await rent.rentYear(w.a);
    expect(year).toHaveLength(12);
    expect(year.find((m) => m.month === shiftMonth(thisMonth, -2))).toMatchObject({ state: "PAID", late: false, amount: 3200000 });
    expect(year.find((m) => m.month === lastMonth)?.state).toBe("OVERDUE");
    expect(year[0].state).toBe("NONE");
    expect(await rent.getRentReceipt(w.b, rows[0].id)).toMatchObject({ property: "Flat 402", landlord: "Meera Rao", paidBy: "Bala", amount: 3200000, shares: [{ name: "Asha", amount: 1600000 }, { name: "Bala", amount: 1600000 }] });
  });
});

describe("contacts", () => {
  it("keeps numbers people type, and shows ones already saved elsewhere once", async () => {
    expect(contacts.contactSchema.safeParse({ name: "Ravi", role: "Plumber", phone: "call me" }).success).toBe(false);
    await contacts.saveContact(w.a, undefined, contacts.contactSchema.parse({ name: "Power cut", role: "Electricity office", phone: "1912" }));
    expect(await contacts.listContacts(w.b)).toMatchObject([{ phone: "1912" }]);
    const milk = { kind: "MILK", unitName: "litre", quantity: "1", unitPrice: "60", startDate: today, vendorName: "Ganesh Dairy", vendorPhone: "9800000001" };
    for (const name of ["Milk", "Curd"]) await deliveries.saveDelivery(w.a, undefined, deliveries.deliverySchema.parse({ ...milk, name }));
    expect(await contacts.linkedContacts(w.a)).toEqual([{ name: "Ganesh Dairy", role: "Milk", phone: "9800000001", href: "/deliveries" }]);
  });
});

describe("the home screen", () => {
  it("knows what is set up and what each part comes to", async () => {
    expect((await getHouse(w.a)).setup).toEqual({ rent: false, electricity: false, maid: false, meals: false, kitchen: false, deliveries: false, bills: false, members: true });
    await rent.saveRentRecord(w.a, undefined, rent.rentSchema.parse({ propertyName: "Flat", monthlyRent: "20000", startDate: today, firstDueDate: today }));
    await electricity.saveMeterReading(w.a, electricity.meterSchema.parse({ date: today, reading: "10" }));
    await deliveries.saveDelivery(w.a, undefined, deliveries.deliverySchema.parse({ kind: "MILK", name: "Milk", unitName: "litre", quantity: "2", unitPrice: "60", startDate: today }));
    await chores.saveChore(w.a, undefined, chores.choreSchema.parse({ title: "Garbage", frequency: "DAILY", nextDue: today }));
    const house = await getHouse(w.b);
    expect(house).toMatchObject({ rent: { next: { dueDate: today, amount: 2000000 }, paidOn: null }, deliverySoFar: 12000, chores: [{ due: true }], setup: { rent: true, electricity: true, deliveries: true, bills: false }, setupHidden: false });
    await setSetupHidden(w.a, true);
    expect((await getHouse(w.b)).setupHidden).toBe(true);
    await setSetupHidden(w.a, false);
    expect((await getHouse(w.b)).setupHidden).toBe(false);
  });

  it("reminds the right person, and never twice", async () => {
    const start = addDays(today, -340);
    await rent.saveRentRecord(w.a, undefined, rent.rentSchema.parse({ propertyName: "Flat", monthlyRent: "20000", startDate: start, endDate: addDays(today, 25), firstDueDate: addDays(today, 20) }));
    await electricity.saveMeterReading(w.a, electricity.meterSchema.parse({ date: addDays(today, -8), reading: "10" }));
    await deliveries.saveDelivery(w.a, undefined, deliveries.deliverySchema.parse({ kind: "MILK", name: "Milk", unitName: "litre", quantity: "1", unitPrice: "60", startDate: `${lastMonth}-01` }));
    await chores.saveChore(w.a, undefined, chores.choreSchema.parse({ title: "Garbage", frequency: "DAILY", nextDue: today, assignedToId: w.b.memberId }));
    await runAutomation(w.a.householdId);
    await runAutomation(w.a.householdId);
    const titles = async (memberId: string) => (await db.notification.findMany({ where: { memberId, type: "GENERAL" }, orderBy: { title: "asc" } })).map((n) => n.title);
    const shared = [expect.stringMatching(/^Milk for .* is not paid yet$/), "Note the electricity meter", expect.stringMatching(/^Your rent agreement ends/)];
    expect(await titles(w.a.memberId)).toEqual(shared);
    expect(await titles(w.b.memberId)).toEqual(expect.arrayContaining(["“Garbage” is due today", ...shared]));
    expect(await titles(w.b.memberId)).toHaveLength(4);
    expect(await db.rentRecord.count({ where: { householdId: w.a.householdId, endDate: { gte: toDbDate(today) } } })).toBe(1);
  });
});
