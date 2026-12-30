import { beforeEach, describe, expect, it } from "vitest";
import { addDays, addMonths, monthEnd, monthOf, shiftMonth, toISO } from "@/lib/dates";
import { db, transaction } from "@/server/db";
import * as bills from "@/server/services/bills";
import { listNotifications, runAutomation } from "@/server/services/notifications";
import { addDeposit, depositSchema, endRentRecord, listRentRecords, rentSchema, saveRentRecord } from "@/server/services/rent";
import { utilityReport } from "@/server/services/reports";
import { createWorld, equal, outcomes, today, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const schedule = async (extra: Record<string, unknown> = {}) =>
  bills.scheduleSchema.parse({ type: "INTERNET", name: "Wi-Fi", categoryId: await w.category("INTERNET"), frequency: "MONTHLY", estimatedAmount: "999", firstDueDate: addMonths(today, -2), ...extra });
const pay = (amount: string, extra: Record<string, unknown> = {}) =>
  bills.payBillSchema.parse({ amount, paidDate: today, paidById: w.a.memberId, paymentMethod: "UPI", split: equal(w.a.memberId, w.b.memberId), ...extra });
const pending = () => bills.listBills(w.a, { status: "PENDING" });
const liveExpenses = () => db.expense.count({ where: { householdId: w.a.householdId, voidedAt: null } });

describe("recurring bills", () => {
  it("never creates the same bill twice, even from parallel runs", async () => {
    await bills.createSchedule(w.a, await schedule());
    const first = (await pending()).length;
    expect(first).toBeGreaterThanOrEqual(4);
    await Promise.all([1, 2, 3, 4].map(() => transaction((tx) => bills.generateBills(tx, w.a.householdId, today))));
    await runAutomation(w.a.householdId);
    expect(await pending()).toHaveLength(first);
  });

  it("follows schedule edits without duplicating or touching confirmed bills", async () => {
    const { id } = await bills.createSchedule(w.a, await schedule());
    const before = await pending();
    const { type, title, dueDate } = before[0];
    await bills.updateBill(w.a, before[0].id, bills.billSchema.parse({ type, title, dueDate, amount: "1100" }));
    await bills.updateSchedule(w.a, id, await schedule({ estimatedAmount: "1200" }));
    const after = await pending();
    expect(after).toHaveLength(before.length);
    expect(after[0]).toMatchObject({ amount: 110000, estimated: false });
    expect(after.slice(1).every((b) => b.amount === 120000 && b.estimated)).toBe(true);
  });

  it("drops untouched bills that an edited schedule no longer has", async () => {
    const { id } = await bills.createSchedule(w.a, await schedule({ frequency: "WEEKLY", firstDueDate: today }));
    const [first, second, third] = await pending();
    await bills.payBill(w.a, first.id, pay("999"));
    const { type, title, dueDate } = second;
    await bills.updateBill(w.a, second.id, bills.billSchema.parse({ type, title, dueDate, amount: "1100" }));
    await db.document.create({ data: { householdId: w.a.householdId, category: "INTERNET_BILL", name: "Wi-Fi bill", billPaymentId: third.id } });

    const moved = addDays(today, 24);
    await bills.updateSchedule(w.a, id, await schedule({ frequency: "WEEKLY", firstDueDate: moved }));
    // Someone set the second amount and attached a file to the third, so those stay.
    expect((await pending()).map((b) => b.dueDate)).toEqual([second.dueDate, third.dueDate, moved, addDays(moved, 7), addDays(moved, 14), addDays(moved, 21)]);
    expect(await bills.listBills(w.a, { status: "PAID" })).toHaveLength(1);
  });

  it("stops generating when paused", async () => {
    const { id } = await bills.createSchedule(w.a, await schedule({ firstDueDate: addDays(today, 40) }));
    await bills.setScheduleActive(w.a, id, false);
    await transaction((tx) => bills.generateBills(tx, w.a.householdId, addMonths(today, 3)));
    expect(await pending()).toHaveLength(1);
  });
});

describe("paying bills", () => {
  it("accepts an amount different from the estimate and records one expense", async () => {
    await bills.createSchedule(w.a, await schedule({ firstDueDate: today }));
    const [bill] = await pending();
    await bills.payBill(w.a, bill.id, pay("1049.50"));
    const [paid] = await bills.listBills(w.a, { status: "PAID" });
    expect(paid).toMatchObject({ amount: 104950, paidBy: "Asha", estimated: false });
    expect(await liveExpenses()).toBe(1);
  });

  it("lets only one of two simultaneous payments through", async () => {
    await bills.createSchedule(w.a, await schedule({ firstDueDate: today }));
    const [bill] = await pending();
    const result = await outcomes([bills.payBill(w.a, bill.id, pay("999")), bills.payBill(w.b, bill.id, pay("999"))]);
    expect(result).toEqual({ ok: 1, codes: ["ALREADY_PAID"] });
    expect(await liveExpenses()).toBe(1);
  });

  it("undoes a payment by voiding its expense, then allows paying again", async () => {
    await bills.createSchedule(w.a, await schedule({ firstDueDate: today }));
    const [bill] = await pending();
    await bills.payBill(w.a, bill.id, pay("999"));
    await bills.undoBillPayment(w.a, bill.id);
    expect(await liveExpenses()).toBe(0);
    await bills.payBill(w.a, bill.id, pay("999"));
    expect(await liveExpenses()).toBe(1);
  });

  it("tracks electricity readings", async () => {
    const bill = bills.billSchema.parse({ type: "ELECTRICITY", title: "BESCOM", amount: "1480", dueDate: today, previousReading: "4210", currentReading: "4395.5" });
    await bills.createBill(w.a, bill);
    expect((await pending())[0].reading).toMatchObject({ units: 18550 });
    expect(await bills.lastMeterReading(w.a)).toBe(439550);
    const month = monthOf(today);
    expect((await utilityReport(w.a, { from: `${month}-01`, to: monthEnd(month) })).electricity).toEqual([{ month, units: 185.5, amount: 148000 }]);
    expect(bills.billSchema.safeParse({ ...bill, amount: "1", previousReading: "10", currentReading: "9" }).success).toBe(false);
  });
});

describe("rent", () => {
  const rent = (extra: Record<string, unknown> = {}) =>
    rentSchema.parse({ propertyName: "Flat 4B", monthlyRent: "32000", startDate: addMonths(today, -1), firstDueDate: addMonths(today, -1), ...extra });

  it("generates monthly rent, tracks the deposit and stops at the end", async () => {
    const { id } = await saveRentRecord(w.a, undefined, rent());
    const bill = (await pending())[0];
    expect(bill).toMatchObject({ type: "RENT", amount: 3200000, overdue: true });
    await expect(saveRentRecord(w.a, undefined, rent())).rejects.toMatchObject({ code: "RENT_ACTIVE" });

    const deposit = (direction: string, amount: string) =>
      addDeposit(w.a, depositSchema.parse({ rentRecordId: id, memberId: w.a.memberId, direction, amount, date: today }));
    await deposit("PAID", "100000");
    await expect(deposit("REFUNDED", "100001")).rejects.toMatchObject({ code: "EXCESS_REFUND" });
    await deposit("REFUNDED", "40000");
    expect((await listRentRecords(w.a))[0].depositHeld).toBe(6000000);
    expect(await liveExpenses()).toBe(0);

    await endRentRecord(w.a, id, today);
    expect((await pending()).every((b) => b.dueDate <= today)).toBe(true);
    const next = await saveRentRecord(w.a, undefined, rent({ firstDueDate: addDays(today, 5) }));
    expect(next.id).not.toBe(id);
  });

  it("removes the bill for the old date when the first due date moves to a later month", async () => {
    const day = "2026-12-29";
    const input = (firstDueDate: string) => rentSchema.parse({ propertyName: "Flat 4B", monthlyRent: "15000", startDate: "2026-09-07", endDate: "2027-07-07", firstDueDate });
    const { id } = await saveRentRecord(w.a, undefined, input(day), day);
    await saveRentRecord(w.a, id, input("2027-01-10"), day);
    expect((await pending()).map((b) => b.dueDate)).toEqual(["2027-01-10", "2027-02-10"]);

    await saveRentRecord(w.a, id, input(day), day);
    expect((await pending()).map((b) => b.dueDate)).toEqual([day, "2027-01-29"]);
  });
});

describe("reminders", () => {
  it("raises overdue and upcoming reminders once per member", async () => {
    await bills.createSchedule(w.a, await schedule({ firstDueDate: addDays(today, -3), frequency: "YEARLY" }));
    await bills.createSchedule(w.a, await schedule({ name: "Gas", type: "GAS", firstDueDate: addDays(today, 2), frequency: "YEARLY" }));
    await runAutomation(w.a.householdId);
    await runAutomation(w.a.householdId);
    for (const ctx of [w.a, w.b]) {
      const titles = (await listNotifications(ctx)).map((n) => n.title).sort();
      expect(titles).toEqual(["Gas is due in 2 days", "Wi-Fi is overdue"]);
    }
    const row = await db.household.findUniqueOrThrow({ where: { id: w.a.householdId } });
    expect(toISO(row.automationRanOn)).toBe(today);
  });
  it("ignores months that are not due", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
});
