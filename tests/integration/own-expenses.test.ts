import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, monthEnd, monthStart, shiftMonth } from "@/lib/dates";
import { db } from "@/server/db";
import { createExpense, setExpenseVoided } from "@/server/services/expenses";
import * as own from "@/server/services/own-expenses";
import { exportRows, EXPORTS, type ExportName } from "@/server/services/reports";
import { getBalances } from "@/server/services/settlements";
import { createWorld, expense, thisMonth, today, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const parse = (fields: Record<string, unknown>) => own.ownExpenseSchema.parse({ amount: "100", kind: "TRANSPORT", date: today, ...fields });
const add = (fields: Record<string, unknown> = {}, ctx = w.a) => own.saveOwnExpense(ctx, undefined, parse(fields));
const lastMonth = shiftMonth(thisMonth, -1);

describe("own expenses", () => {
  it("adds up a month by what it was for, with the month before and the share of the house", async () => {
    await add({ amount: "85.50", note: "Auto" });
    await add({ amount: "14.50" });
    await add({ amount: "240", kind: "FOOD", date: monthStart(thisMonth) });
    await add({ amount: "700", kind: "SHOPPING", date: monthEnd(lastMonth) });
    await add({ amount: "9999", date: monthStart(lastMonth) }, w.b);
    await createExpense(w.b, await expense(w, { amount: "2000", paidById: w.b.memberId }));
    const removed = await createExpense(w.a, await expense(w, { amount: "500" }));
    await setExpenseVoided(w.a, removed.id, true);

    const month = await own.getOwnMonth(w.a, thisMonth);
    expect(month).toMatchObject({ total: 34000, before: 70000, houseShare: 100000, kinds: [{ kind: "FOOD", amount: 24000 }, { kind: "TRANSPORT", amount: 10000 }] });
    expect(month.expenses).toHaveLength(3);
    expect(await own.getOwnMonth(w.a, lastMonth)).toMatchObject({ total: 70000, before: 0, houseShare: 0 });
    expect(await own.ownSpend(w.a, thisMonth)).toBe(34000);
  });

  it("leaves no trace in the household", async () => {
    const before = await db.activityLog.count({ where: { householdId: w.a.householdId } });
    const { id } = await add({ amount: "4321", note: "Secret trip", trip: "Goa" });
    await own.saveOwnExpense(w.a, id, parse({ amount: "4322", note: "Secret trip", trip: "Goa" }));
    expect((await getBalances(w.a)).transfers).toEqual([]);
    expect(await db.expense.count({ where: { householdId: w.a.householdId } })).toBe(0);
    for (const name of Object.keys(EXPORTS) as ExportName[]) {
      expect(JSON.stringify(await exportRows(w.a, name, { from: addDays(today, -60), to: today })), name).not.toMatch(/Secret|432[12]/);
    }
    await own.deleteOwnExpense(w.a, id);
    expect(await db.activityLog.count({ where: { householdId: w.a.householdId } })).toBe(before);
    expect(await db.ownExpense.count({ where: { id } })).toBe(0);
    await expect(own.deleteOwnExpense(w.a, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps a trip together across months and spellings", async () => {
    await add({ amount: "4800", kind: "TRIP", trip: "Goa", date: monthEnd(lastMonth) });
    await add({ amount: "1200", kind: "FOOD", trip: " goa ", date: monthStart(thisMonth) });
    await add({ amount: "300", trip: "Goa 100%", date: addDays(monthStart(lastMonth), 1) });
    await add({ amount: "50" });
    expect(await own.listTrips(w.a)).toEqual([
      { name: "Goa", total: 600000, from: monthEnd(lastMonth), to: monthStart(thisMonth) },
      { name: "Goa 100%", total: 30000, from: addDays(monthStart(lastMonth), 1), to: addDays(monthStart(lastMonth), 1) },
    ]);
    expect(await own.getTrip(w.a, "GOA")).toMatchObject({ total: 600000, kinds: [{ kind: "TRIP" }, { kind: "FOOD" }] });
    expect((await own.getTrip(w.a, "goa 100%")).total).toBe(30000);
    await add({ amount: "1", trip: "a_b\\c" });
    await add({ amount: "2", trip: "A_B\\C" });
    expect((await own.getTrip(w.a, "a_b\\c")).total).toBe(300);
    expect((await own.getTrip(w.a, "G%")).expenses).toEqual([]);
    expect((await own.getTrip(w.a, "Go_")).expenses).toEqual([]);
  });

  it("can be changed, including its date and trip", async () => {
    const { id } = await add({ note: "Cab", trip: "Goa" });
    await own.saveOwnExpense(w.a, id, parse({ amount: "150", kind: "HEALTH", date: monthStart(lastMonth) }));
    expect((await own.getOwnMonth(w.a, lastMonth)).expenses).toEqual([{ id, kind: "HEALTH", amount: 15000, date: monthStart(lastMonth), note: null, trip: null }]);
    expect(await own.listTrips(w.a)).toEqual([]);
  });

  it("saves a repeated tap once, and refuses a day to come or a mistyped year", async () => {
    const idempotencyKey = randomUUID();
    const [first, again] = await Promise.all([add({ idempotencyKey }), add({ idempotencyKey })]);
    expect(first.id).toBe(again.id);
    // The same key from another person is another expense.
    expect((await add({ idempotencyKey }, w.b)).id).not.toBe(first.id);
    await expect(add({ date: addDays(today, 1) })).rejects.toMatchObject({ code: "FUTURE_DATE", field: "date" });
    await expect(add({ date: "0026-12-01" })).rejects.toMatchObject({ code: "OLD_DATE" });
    expect(own.ownExpenseSchema.safeParse({ amount: "0", kind: "TRANSPORT", date: today }).success).toBe(false);
    expect(own.ownExpenseSchema.safeParse({ amount: "5", kind: "RENT", date: today }).success).toBe(false);
  });
});
