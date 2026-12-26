import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { shiftMonth } from "@/lib/dates";
import { db } from "@/server/db";
import { getBudgetStatus, setBudget } from "@/server/services/budgets";
import { createExpense, listExpenses, setExpenseVoided, updateExpense } from "@/server/services/expenses";
import { financialReport, monthRange, toCsv } from "@/server/services/reports";
import { createSettlement, getBalances, settlementSchema, voidSettlement } from "@/server/services/settlements";
import { createWorld, equal, expense, outcomes, thisMonth, today, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const settle = (amount: string, extra: Record<string, unknown> = {}) =>
  settlementSchema.parse({ fromId: w.b.memberId, toId: w.a.memberId, amount, date: today, paymentMethod: "UPI", ...extra });
const debts = async () => (await getBalances(w.a)).transfers.map((t) => [t.fromName, t.toName, t.amount]);

describe("expenses and settlements", () => {
  it("follows the worked example in the brief", async () => {
    await createExpense(w.a, await expense(w));
    expect(await debts()).toEqual([["Bala", "Asha", 100000]]);

    await createExpense(w.b, await expense(w, { title: "Electricity", amount: "1500", paidById: w.b.memberId }));
    expect(await debts()).toEqual([["Bala", "Asha", 25000]]);

    await createSettlement(w.b, settle("250"));
    expect(await debts()).toEqual([]);
    // A settlement moves money between members. It is not spending.
    expect((await listExpenses(w.a, {})).total).toBe(350000);
    expect((await financialReport(w.a, monthRange(thisMonth))).total).toBe(350000);
  });

  it("stores percentage, custom and individual splits", async () => {
    const shares = (x: string, y: string) => [{ memberId: w.a.memberId, value: x }, { memberId: w.b.memberId, value: y }];
    await createExpense(w.a, await expense(w, { amount: "1000", split: { scope: "SHARED", type: "PERCENTAGE", shares: shares("70", "30") } }));
    expect(await debts()).toEqual([["Bala", "Asha", 30000]]);
    await createExpense(w.a, await expense(w, { title: "Custom", amount: "500", split: { scope: "SHARED", type: "CUSTOM", shares: shares("400.50", "99.50") } }));
    expect(await debts()).toEqual([["Bala", "Asha", 39950]]);
    // Asha buys something only for Bala, who then owes all of it.
    await createExpense(w.a, await expense(w, { title: "Bala's shoes", amount: "100", split: { scope: "INDIVIDUAL", ownerId: w.b.memberId } }));
    expect(await debts()).toEqual([["Bala", "Asha", 49950]]);
    const report = await financialReport(w.a, monthRange(thisMonth));
    expect([report.total, report.personal]).toEqual([150000, 10000]);
  });

  it("warns before overpaying, and allows it when confirmed", async () => {
    await createExpense(w.a, await expense(w));
    await expect(createSettlement(w.b, settle("1200"))).rejects.toMatchObject({ code: "OVER_SETTLEMENT" });
    const { id } = await createSettlement(w.b, settle("1200", { allowExcess: true }));
    expect(await debts()).toEqual([["Asha", "Bala", 20000]]);
    await voidSettlement(w.a, id);
    expect(await debts()).toEqual([["Bala", "Asha", 100000]]);
  });

  it("lets only one of two simultaneous full settlements through", async () => {
    await createExpense(w.a, await expense(w));
    const result = await outcomes([createSettlement(w.a, settle("1000")), createSettlement(w.b, settle("1000"))]);
    expect(result).toEqual({ ok: 1, codes: ["OVER_SETTLEMENT"] });
  });

  it("does not record a double-tapped form twice", async () => {
    const input = await expense(w, { idempotencyKey: randomUUID(), allowDuplicate: "true" });
    const results = await Promise.all([1, 2, 3].map(() => createExpense(w.a, input)));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect((await listExpenses(w.a, {})).count).toBe(1);
  });

  it("flags a likely duplicate from the other person", async () => {
    await createExpense(w.a, await expense(w));
    await expect(createExpense(w.b, await expense(w, { title: "Weekly shop" }))).rejects.toMatchObject({ code: "POSSIBLE_DUPLICATE" });
    await createExpense(w.b, await expense(w, { allowDuplicate: "true" }));
    expect((await listExpenses(w.a, {})).count).toBe(2);
  });

  it("recalculates after edits, removal and restore, and keeps an audit trail", async () => {
    const { id } = await createExpense(w.a, await expense(w));
    await updateExpense(w.b, id, await expense(w, { amount: "3000.01" }));
    expect(await debts()).toEqual([["Bala", "Asha", 150000]]);
    await setExpenseVoided(w.a, id, true, "Entered by mistake");
    expect(await debts()).toEqual([]);
    await setExpenseVoided(w.a, id, false);
    expect(await debts()).toEqual([["Bala", "Asha", 150000]]);
    const log = await db.activityLog.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["expense.created", "expense.updated", "expense.voided", "expense.restored"]);
  });
});

describe("database safeguards", () => {
  it("refuses to delete expenses or rewrite the audit log", async () => {
    const { id } = await createExpense(w.a, await expense(w));
    await expect(db.expense.delete({ where: { id } })).rejects.toThrow(/append-only/);
    await expect(db.activityLog.updateMany({ where: { entityId: id }, data: { summary: "x" } })).rejects.toThrow(/append-only/);
  });
  it("refuses splits that do not match the amount", async () => {
    const { id } = await createExpense(w.a, await expense(w));
    await expect(db.expenseSplit.updateMany({ where: { expenseId: id }, data: { amount: "1" } })).rejects.toThrow(/add up/);
  });
});

describe("budgets", () => {
  it("carries a budget forward and compares it with shared spending", async () => {
    const groceries = await w.category("GROCERIES");
    await setBudget(w.a, { month: shiftMonth(thisMonth, -2), categoryId: undefined, amount: 4000000 });
    await setBudget(w.a, { month: thisMonth, categoryId: groceries, amount: 800000 });
    await setBudget(w.a, { month: thisMonth, categoryId: groceries, amount: 900000 });
    await createExpense(w.a, await expense(w));
    await createExpense(w.a, await expense(w, { title: "Personal", amount: "10", split: { scope: "INDIVIDUAL", ownerId: w.a.memberId } }));
    const status = await getBudgetStatus(w.a, thisMonth);
    expect(status.overall).toMatchObject({ budget: 4000000, spent: 200000 });
    expect(status.categories.find((c) => c.categoryId === groceries)).toMatchObject({ budget: 900000, spent: 200000 });
    expect((await getBudgetStatus(w.a, shiftMonth(thisMonth, -3))).overall.budget).toBe(0);
  });
});

describe("reports", () => {
  it("reports contribution, share and category totals", async () => {
    await createExpense(w.a, await expense(w));
    await createExpense(w.b, await expense(w, { title: "Net", amount: "999", paidById: w.b.memberId, categoryId: await w.category("INTERNET"), split: equal(w.a.memberId, w.b.memberId) }));
    const report = await financialReport(w.a, monthRange(thisMonth));
    expect(report.members.map((m) => [m.name, m.paid, m.share])).toEqual([["Asha", 200000, 149950], ["Bala", 99900, 149950]]);
    expect(report.categories).toEqual([{ key: "GROCERIES", name: "Groceries", amount: 200000 }, { key: "INTERNET", name: "Internet", amount: 99900 }]);
  });
  it("defuses spreadsheet formulas in CSV", () => {
    expect(toCsv([["=HYPERLINK(1)", "-50.00", 'a "b", c']])).toBe(`\uFEFF'=HYPERLINK(1),-50.00,"a ""b"", c"\r\n`);
  });
});
