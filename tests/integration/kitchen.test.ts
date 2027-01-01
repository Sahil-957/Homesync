import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, monthOf, monthStart } from "@/lib/dates";
import { db } from "@/server/db";
import * as expenses from "@/server/services/expenses";
import { getHouse } from "@/server/services/house";
import * as kitchen from "@/server/services/kitchen";
import { planDay, dayPlanSchema } from "@/server/services/meals";
import { createPurchase } from "@/server/services/purchases";
import { getBalances } from "@/server/services/settlements";
import * as shopping from "@/server/services/shopping";
import { createWorld, equal, item, ledgerMatches, outcomes, purchase, stockOf, thisMonth, today, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const need = (add: string, ctx = w.a) => kitchen.changeNeeds(ctx, kitchen.needsSchema.parse({ add }));
const drop = (names: string[], ctx = w.a, add?: string) => kitchen.changeNeeds(ctx, kitchen.needsSchema.parse({ drop: names, add }));
const names = async () => (await kitchen.listNeeds(w.a)).map((n) => n.name);
const idsOf = async (...wanted: string[]) => (await kitchen.listNeeds(w.a)).filter((n) => wanted.includes(n.name)).map((n) => n.id);
const buy = (amount: string, itemIds: string[], extra: Record<string, unknown> = {}, ctx = w.a) =>
  kitchen.recordBuy(ctx, kitchen.buySchema.parse({ itemIds: JSON.stringify(itemIds), amount, date: today, paidById: ctx.memberId, paymentMethod: "UPI", split: equal(w.a.memberId, w.b.memberId), ...extra }));
const expenseCount = () => db.expense.count({ where: { householdId: w.a.householdId, voidedAt: null } });

describe("the list", () => {
  it("is one list for both, without repeats, even when both add at once", async () => {
    const work = await outcomes([need("milk, eggs"), need("Milk, onion 2 kg", w.b), need("eggs", w.b), need("doodh")]);
    expect(work.ok).toBe(4);
    expect((await names()).sort()).toEqual(["Eggs", "Milk", "Onion"]);
    expect(await db.shoppingList.count({ where: { householdId: w.a.householdId } })).toBe(1);
  });

  it("raises an amount that is typed again, and can be changed or dropped", async () => {
    await need("onion");
    await need("onion 3 kg");
    const [onion] = await kitchen.listNeeds(w.a);
    expect(onion).toMatchObject({ quantity: 3000, unit: "KG" });
    await kitchen.setNeedQuantity(w.b, kitchen.needQuantitySchema.parse({ id: onion.id, quantity: "0.5" }));
    expect((await kitchen.listNeeds(w.a))[0].quantity).toBe(500);
    await drop(["onions"]);
    expect(await names()).toEqual([]);
    await drop(["onion"]);
    // Taken off and added again in one save starts from the usual amount.
    await need("eggs 30, milk");
    await drop(["Eggs", "milk"], w.b, "eggs, bread");
    expect((await kitchen.listNeeds(w.a)).map((n) => [n.name, n.quantity])).toEqual([["Eggs", 12_000], ["Bread", 1000]]);
    // A name with a comma goes by its whole name, and leaves the others alone.
    const { listId } = await db.shoppingListItem.findFirstOrThrow({ where: { list: { householdId: w.a.householdId } } });
    await db.shoppingListItem.create({ data: { listId, name: "Bread, brown", quantity: "1", unit: "PCS" } });
    await drop(["Bread, brown"]);
    expect(await names()).toEqual(["Eggs", "Bread"]);
  });

  it("knows one thing by its other names, also when stock put it there", async () => {
    await item(w, "Onions", "KG", { openingStock: "0", minStock: "1", reorderQuantity: "2" }, "VEGETABLES");
    await shopping.addLowStock(w.a);
    await need("onion 3 kg, kanda, wheat flour");
    await need("atta 2, paneer");
    const list = await kitchen.listNeeds(w.a);
    expect(list.map((n) => [n.name, n.quantity, n.unit])).toEqual([["Onions", 3000, "KG"], ["Atta", 5000, "KG"], ["Paneer", 200_000, "G"]]);
    await need("paneer, paneer 2");
    expect((await kitchen.listNeeds(w.a))[2]).toMatchObject({ quantity: 2000, unit: "PACK" });
  });

  it("refuses an empty line and very long ones", async () => {
    await expect(need(" , ,")).rejects.toMatchObject({ code: "NOTHING_TYPED" });
    await expect(need(Array.from({ length: 61 }, (_, i) => `a${i}`).join(","))).rejects.toMatchObject({ code: "TOO_MANY" });
  });

  it("suggests what the planned dishes need", async () => {
    await planDay(w.a, dayPlanSchema.parse({ date: addDays(today, 1), meals: JSON.stringify({ DINNER: ["Chicken curry"] }) }));
    await planDay(w.a, dayPlanSchema.parse({ date: addDays(today, 2), meals: JSON.stringify({ DINNER: ["Palak paneer"] }) }));
    const { cooking } = await kitchen.getKitchen(w.a);
    expect(cooking.dishes).toEqual(["Chicken curry"]);
    expect(cooking.foods).toContain("Chicken");
    expect(cooking.foods).not.toContain("Spinach");
  });
});

describe("buying", () => {
  it("turns what was bought into one shared expense and keeps the rest on the list", async () => {
    await need("milk, eggs, chicken");
    await buy("420", await idsOf("Milk", "Eggs"), { extra: "curry leaves, chocolate 2" });
    expect(await names()).toEqual(["Chicken"]);
    expect(await expenseCount()).toBe(1);
    const expense = await db.expense.findFirstOrThrow({ where: { householdId: w.a.householdId }, include: { category: true, splits: true } });
    expect(expense).toMatchObject({ title: "Milk, Eggs, Curry leaves and Chocolate", source: "MANUAL", description: "Milk 1 L, Eggs 12, Curry leaves 1, Chocolate 2" });
    expect(expense.category.systemKey).toBe("GROCERIES");
    expect(expense.splits.map((s) => Number(s.amount))).toEqual([210, 210]);
    expect((await getBalances(w.a)).transfers).toMatchObject([{ fromId: w.b.memberId, toId: w.a.memberId, amount: 21000 }]);

    const seen = await kitchen.getKitchen(w.b);
    expect(seen).toMatchObject({ spent: 42000, bought: [{ amount: 42000, by: "Asha", canUndo: true, fromList: true }] });
    expect(seen.own.sort()).toEqual(["Chocolate", "Curry leaves"]);
    expect(await getHouse(w.a)).toMatchObject({ kitchen: { toBuy: ["Chicken"], spent: 42000 }, setup: { kitchen: true } });
  });

  it("can be used without a list, and counts a typed thing that was on it", async () => {
    await need("milk, eggs");
    await buy("60", [], { extra: "milk" });
    expect(await names()).toEqual(["Eggs"]);
    await buy("80", await idsOf("Eggs"));
    await buy("30", [], { extra: "coriander" });
    expect(await names()).toEqual([]);
    expect(await expenseCount()).toBe(3);
  });

  it("records the same shopping once, whoever presses first", async () => {
    await need("milk, eggs");
    const ids = await idsOf("Milk", "Eggs");
    const both = await outcomes([buy("100", ids), buy("100", ids, {}, w.b)]);
    expect(both).toEqual({ ok: 1, codes: ["ALREADY_BOUGHT"] });
    await need("bread");
    const idempotencyKey = randomUUID();
    const bread = await idsOf("Bread");
    const [first, again] = await Promise.all([buy("45", bread, { idempotencyKey }), buy("45", bread, { idempotencyKey })]);
    expect(first.id).toBe(again.id);
    expect(await expenseCount()).toBe(2);
  });

  it("refuses nothing, a future day, and things someone removed meanwhile", async () => {
    await need("milk");
    const ids = await idsOf("Milk");
    await expect(buy("10", [])).rejects.toMatchObject({ code: "NOTHING_CHOSEN" });
    await expect(buy("10", ids, { date: addDays(today, 1) })).rejects.toMatchObject({ code: "FUTURE_DATE" });
    await expect(buy("10", ids, { date: "0026-12-20" })).rejects.toMatchObject({ code: "OLD_DATE", field: "date" });
    await drop(["Milk"], w.b);
    await expect(buy("10", ids)).rejects.toMatchObject({ code: "LIST_CHANGED" });
    expect(await expenseCount()).toBe(0);
  });

  it("undoes a purchase: no expense, and everything back on the one list", async () => {
    await need("milk, eggs");
    const first = await buy("100", await idsOf("Milk", "Eggs"));
    await kitchen.undoBuy(w.b, first.id);
    expect(await names()).toEqual(["Milk", "Eggs"]);
    expect((await kitchen.listNeeds(w.a)).every((n) => !n.checked)).toBe(true);
    expect(await expenseCount()).toBe(0);
    await expect(kitchen.undoBuy(w.a, first.id)).rejects.toMatchObject({ code: "NOT_FOUND" });

    // A newer list was started meanwhile and already has milk on it.
    const second = await buy("100", await idsOf("Milk", "Eggs"));
    await need("milk, onion");
    await kitchen.undoBuy(w.a, second.id);
    expect((await names()).sort()).toEqual(["Eggs", "Milk", "Onion"]);
    expect(await db.shoppingList.count({ where: { householdId: w.a.householdId } })).toBe(1);
  });

  it("adds an earlier purchase to its own month, without touching the list or the stock", async () => {
    const onions = await item(w, "Onion", "KG", { openingStock: "1" }, "VEGETABLES");
    await need("milk, onion 3 kg");
    const date = addDays(monthStart(thisMonth), -40);
    // The list is ignored even if something from it is sent along.
    const { id } = await buy("250", await idsOf("Milk"), { extra: "milk 2, onion, sugar", date, earlier: "true" });
    expect((await kitchen.listNeeds(w.a)).map((n) => [n.name, n.quantity])).toEqual([["Milk", 1000], ["Onion", 3000]]);
    expect(await stockOf(onions)).toBe(1);
    expect(await kitchen.getKitchen(w.a)).toMatchObject({ spent: 0, bought: [] });
    const then = await kitchen.getKitchen(w.b, today, monthOf(date));
    expect(then).toMatchObject({ spent: 25000, bought: [{ id, title: "Milk, Onion and Sugar", date, amount: 25000, canUndo: true, fromList: false }] });
    expect(then.needs).toHaveLength(2);
    expect((await getBalances(w.a)).transfers).toMatchObject([{ fromId: w.b.memberId, amount: 12500 }]);

    await expect(buy("10", await idsOf("Milk"), { earlier: "true" })).rejects.toMatchObject({ code: "NOTHING_CHOSEN" });
    await kitchen.undoBuy(w.a, id);
    expect(await names()).toEqual(["Milk", "Onion"]);
    expect((await kitchen.getKitchen(w.a, today, monthOf(date))).bought).toEqual([]);
    expect(await expenseCount()).toBe(0);
  });

  it("only undoes its own kind of expense", async () => {
    const rent = await expenses.createExpense(w.a, expenses.expenseSchema.parse({ title: "Sofa", amount: "65", categoryId: await w.category("OTHER"), date: today, paidById: w.a.memberId, paymentMethod: "CASH", split: equal(w.a.memberId) }));
    await expect(kitchen.undoBuy(w.a, rent.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const flour = await item(w, "Flour");
    await createPurchase(w.a, purchase(w, [{ itemId: flour, quantity: "1", unit: "KG", totalPrice: "80" }]));
    const [itemised] = (await kitchen.getKitchen(w.a)).bought;
    expect(itemised).toMatchObject({ canUndo: false });
    await expect(kitchen.undoBuy(w.a, itemised.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("leaves the expense open to correction like any other", async () => {
    const { id } = await buy("100", [], { extra: "milk" });
    const input = expenses.expenseSchema.parse({ title: "Milk", amount: "65", categoryId: await w.category("GROCERIES"), date: today, paidById: w.b.memberId, paymentMethod: "CASH", split: equal(w.a.memberId, w.b.memberId) });
    await expenses.updateExpense(w.a, id, input);
    expect((await kitchen.getKitchen(w.a)).bought[0]).toMatchObject({ amount: 6500, by: "Bala" });
    await expenses.setExpenseVoided(w.a, id, true);
    expect(await kitchen.getKitchen(w.a)).toMatchObject({ bought: [], spent: 0 });
  });

  it("keeps tracked stock right, in its own unit, both ways", async () => {
    const onions = await item(w, "Onion", "G", { openingStock: "500" }, "VEGETABLES");
    await need("onion 2 kg, milk");
    const { id } = await buy("90", await idsOf("Onion", "Milk"));
    expect(await stockOf(onions)).toBe(2500);
    await kitchen.undoBuy(w.a, id);
    expect(await stockOf(onions)).toBe(500);
    expect(await ledgerMatches(onions)).toBe(true);
  });

  it("shows as bought on the detailed list, and cannot be ticked or removed there", async () => {
    await need("milk, eggs");
    const [milk] = await idsOf("Milk");
    await buy("50", [milk]);
    const [list] = await shopping.listShoppingLists(w.a);
    expect(list).toMatchObject({ total: 2, done: 1, status: "ACTIVE" });
    expect((await shopping.getShoppingList(w.a, list.id))!.items.map((i) => i.purchased)).toEqual([true, false]);
    await expect(shopping.removeListItem(w.a, milk)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(shopping.setItemChecked(w.a, milk, false)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
