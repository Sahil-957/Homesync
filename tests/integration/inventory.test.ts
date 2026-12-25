import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, toISO } from "@/lib/dates";
import { toMilli } from "@/lib/units";
import { db } from "@/server/db";
import { getItem, changeStock, stockChangeSchema, updateItem, itemSchema } from "@/server/services/inventory";
import { createPurchase, getItemPrices, getPurchase, updatePurchase, voidPurchase } from "@/server/services/purchases";
import { getBalances } from "@/server/services/settlements";
import { addListItem, addLowStock, createList, getShoppingList, listItemSchema } from "@/server/services/shopping";
import { createWorld, item, ledgerMatches, outcomes, purchase, stockOf, today, type World } from "./fixtures";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const change = (itemId: string, kind: string, quantity: string, extra: Record<string, unknown> = {}) =>
  changeStock(w.a, stockChangeSchema.parse({ itemId, kind, quantity, ...extra }));
const expenses = () => db.expense.findMany({ where: { householdId: w.a.householdId, voidedAt: null }, include: { category: true } });

describe("grocery purchases", () => {
  it("updates stock, movements, prices and exactly one expense together", async () => {
    const rice = await item(w, "Rice", "KG", { openingStock: "1" });
    const { id, expenseId } = await createPurchase(
      w.a,
      purchase(w, [
        { itemId: rice, quantity: "5", unit: "KG", totalPrice: "400" },
        { newItem: { name: "Milk", categoryId: await w.category("DAIRY", "INVENTORY") }, quantity: "2", unit: "L", totalPrice: "130.50" },
      ], { discount: "30.50", extraCharges: "20" }),
    );
    expect(await stockOf(rice)).toBe(6);
    const milk = await db.inventoryItem.findFirstOrThrow({ where: { householdId: w.a.householdId, name: "Milk" } });
    expect(await stockOf(milk.id)).toBe(2);
    expect(milk.lastPrice?.toString()).toBe("65.25");

    const list = await expenses();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: expenseId, source: "PURCHASE", category: { systemKey: "GROCERIES" } });
    expect(list[0].amount.toString()).toBe("520");
    expect(await db.inventoryMovement.count({ where: { purchaseId: id, type: "PURCHASE" } })).toBe(2);
    expect(await db.itemPriceHistory.count({ where: { purchaseId: id } })).toBe(2);
    expect((await getBalances(w.a)).transfers[0].amount).toBe(26000);
  });

  it("converts units and compares prices per item unit", async () => {
    const rice = await item(w, "Rice");
    await createPurchase(w.a, purchase(w, [{ itemId: rice, quantity: "500", unit: "G", totalPrice: "45" }], { date: addDays(today, -20), storeName: "Mart A" }));
    await createPurchase(w.a, purchase(w, [{ itemId: rice, quantity: "2", unit: "KG", totalPrice: "160" }], { date: addDays(today, -10), storeName: "Mart B" }));
    await createPurchase(w.a, purchase(w, [{ itemId: rice, quantity: "1", unit: "KG", totalPrice: "100" }], { storeName: "Mart A" }));
    expect(await stockOf(rice)).toBe(3.5);
    const { stats, stores } = await getItemPrices(w.a, rice);
    expect(stats).toEqual({ current: 10000, previous: 8000, lowest: 8000, highest: 10000, average: 9000, change: 25 });
    expect(stores.map((s) => [s.store, s.average])).toEqual([["Mart B", 8000], ["Mart A", 9500]]);
  });

  it("rolls everything back when any line fails", async () => {
    const rice = await item(w, "Rice");
    const dairy = await w.category("DAIRY", "INVENTORY");
    await expect(
      createPurchase(w.a, purchase(w, [
        { newItem: { name: "Curd", categoryId: dairy }, quantity: "1", unit: "KG", totalPrice: "50" },
        { itemId: rice, quantity: "1", unit: "L", totalPrice: "50" },
      ])),
    ).rejects.toMatchObject({ code: "UNIT_MISMATCH" });
    expect(await expenses()).toHaveLength(0);
    expect(await db.groceryPurchase.count({ where: { householdId: w.a.householdId } })).toBe(0);
    expect(await db.inventoryItem.count({ where: { householdId: w.a.householdId, name: "Curd" } })).toBe(0);
    expect(await stockOf(rice)).toBe(0);
  });

  it("records a resubmitted form once", async () => {
    const rice = await item(w, "Rice");
    const input = purchase(w, [{ itemId: rice, quantity: "1", unit: "KG", totalPrice: "80" }], { idempotencyKey: randomUUID() });
    await Promise.all([createPurchase(w.a, input), createPurchase(w.a, input)]);
    expect(await stockOf(rice)).toBe(1);
    expect(await expenses()).toHaveLength(1);
  });

  it("moves stock only by the difference when edited, and reuses the expense", async () => {
    const [rice, dal] = [await item(w, "Rice"), await item(w, "Dal", "KG", {}, "PULSES")];
    const { id, expenseId } = await createPurchase(w.a, purchase(w, [{ itemId: rice, quantity: "5", unit: "KG", totalPrice: "400" }]));
    await updatePurchase(w.b, id, purchase(w, [
      { itemId: rice, quantity: "3", unit: "KG", totalPrice: "240" },
      { itemId: dal, quantity: "1", unit: "KG", totalPrice: "150" },
    ]));
    expect([await stockOf(rice), await stockOf(dal)]).toEqual([3, 1]);
    expect([await ledgerMatches(rice), await ledgerMatches(dal)]).toEqual([true, true]);
    const list = await expenses();
    expect(list.map((e) => [e.id, e.amount.toString()])).toEqual([[expenseId, "390"]]);
    expect((await getPurchase(w.a, id))?.items).toHaveLength(2);
  });

  it("reverses stock, price and expense when removed", async () => {
    const rice = await item(w, "Rice");
    const { id } = await createPurchase(w.a, purchase(w, [{ itemId: rice, quantity: "2", unit: "KG", totalPrice: "160" }]));
    await change(rice, "CONSUMPTION", "0.5");
    await expect(voidPurchase(w.a, id)).rejects.toMatchObject({ code: "NEGATIVE_STOCK" });
    await voidPurchase(w.a, id, true);
    expect(await stockOf(rice)).toBe(-0.5);
    expect(await expenses()).toHaveLength(0);
    expect((await getItemPrices(w.a, rice)).stats).toBeNull();
    await expect(voidPurchase(w.a, id)).rejects.toMatchObject({ code: "VOIDED" });
  });

  it("files a supplies-only bill under household supplies", async () => {
    const soap = await item(w, "Detergent", "KG", {}, "CLEANING");
    await createPurchase(w.a, purchase(w, [{ itemId: soap, quantity: "1", unit: "KG", totalPrice: "220" }]));
    expect((await expenses())[0].category.systemKey).toBe("SUPPLIES");
  });

  it("replaces an expiry date that had already passed when the new batch was bought", async () => {
    const milk = await item(w, "Milk", "L", {}, "DAIRY");
    const buy = (date: string, expiryDate: string) => createPurchase(w.a, purchase(w, [{ itemId: milk, quantity: "1", unit: "L", totalPrice: "60", expiryDate }], { date }));
    await buy(addDays(today, -30), addDays(today, -27));
    await buy(today, addDays(today, 3));
    expect((await getItem(w.a, milk))?.expiryDate).toBe(addDays(today, 3));
  });

  it("keeps the older expiry date while old stock remains", async () => {
    const milk = await item(w, "Milk", "L", {}, "DAIRY");
    const buy = (expiryDate: string) => createPurchase(w.a, purchase(w, [{ itemId: milk, quantity: "1", unit: "L", totalPrice: "60", expiryDate }]));
    await buy(addDays(today, 3));
    await buy(addDays(today, 6));
    expect((await getItem(w.a, milk))?.expiryDate).toBe(addDays(today, 3));
    await change(milk, "CONSUMPTION", "2");
    await buy(addDays(today, 9));
    expect((await getItem(w.a, milk))?.expiryDate).toBe(addDays(today, 9));
  });
});

describe("stock ledger", () => {
  it("records every kind of change and always explains the balance", async () => {
    const rice = await item(w, "Rice", "KG", { openingStock: "5" });
    await change(rice, "ADDITION", "2");
    await change(rice, "CONSUMPTION", "1.25");
    await change(rice, "WASTAGE", "0.25", { reason: "Weevils" });
    await change(rice, "RETURN", "1");
    await change(rice, "ADJUSTMENT", "4");
    expect(await stockOf(rice)).toBe(4);
    expect(await ledgerMatches(rice)).toBe(true);
    const moves = await db.inventoryMovement.findMany({ where: { itemId: rice }, orderBy: { createdAt: "asc" } });
    expect(moves.map((m) => [m.type, Number(m.quantityDelta), Number(m.balanceAfter)])).toEqual([
      ["OPENING", 5, 5], ["ADDITION", 2, 7], ["CONSUMPTION", -1.25, 5.75], ["WASTAGE", -0.25, 5.5], ["RETURN", -1, 4.5], ["ADJUSTMENT", -0.5, 4],
    ]);
    await expect(db.inventoryMovement.deleteMany({ where: { itemId: rice } })).rejects.toThrow(/append-only/);
  });

  it("blocks negative stock unless someone authorises it", async () => {
    const rice = await item(w, "Rice", "KG", { openingStock: "1" });
    await expect(change(rice, "CONSUMPTION", "2")).rejects.toMatchObject({ code: "NEGATIVE_STOCK" });
    expect(await stockOf(rice)).toBe(1);
    await change(rice, "CONSUMPTION", "2", { allowNegative: true });
    const last = await db.inventoryMovement.findFirstOrThrow({ where: { itemId: rice }, orderBy: { createdAt: "desc" } });
    expect(last.negativeAuthorized).toBe(true);
  });

  it("survives simultaneous deductions without losing or inventing stock", async () => {
    const rice = await item(w, "Rice", "KG", { openingStock: "5" });
    const result = await outcomes(Array.from({ length: 8 }, () => change(rice, "CONSUMPTION", "1")));
    expect(result.ok).toBe(5);
    expect(result.codes).toEqual(["NEGATIVE_STOCK", "NEGATIVE_STOCK", "NEGATIVE_STOCK"]);
    expect(await stockOf(rice)).toBe(0);
    expect(await ledgerMatches(rice)).toBe(true);
  });

  it("detects low and empty stock, and notifies both members once per crossing", async () => {
    const rice = await item(w, "Rice", "KG", { openingStock: "5", minStock: "2" });
    expect((await getItem(w.a, rice))?.status).toBe("OK");
    await change(rice, "CONSUMPTION", "3");
    expect(await getItem(w.a, rice)).toMatchObject({ status: "LOW", suggested: toMilli(2) });
    await change(rice, "CONSUMPTION", "0.5");
    expect(await db.notification.count({ where: { householdId: w.a.householdId, type: "LOW_STOCK" } })).toBe(2);
    await change(rice, "CONSUMPTION", "1.5");
    expect((await getItem(w.a, rice))?.status).toBe("OUT");
  });

  it("locks the unit once there is history", async () => {
    const rice = await item(w, "Rice", "KG", { openingStock: "5" });
    const input = itemSchema.parse({ name: "Rice", unit: "G", categoryId: await w.category("GRAINS", "INVENTORY") });
    await expect(updateItem(w.a, rice, input)).rejects.toMatchObject({ code: "UNIT_LOCKED" });
  });
});

describe("shopping lists", () => {
  it("suggests low items once, then closes when they are bought", async () => {
    const rice = await item(w, "Rice", "KG", { openingStock: "1", minStock: "2" });
    await item(w, "Salt", "KG", { openingStock: "5", minStock: "1" });
    const list = await createList(w.a, { name: "Weekly" });
    expect((await addLowStock(w.a, list.id)).added).toBe(1);
    expect((await addLowStock(w.a, list.id)).added).toBe(0);
    await addListItem(w.b, listItemSchema.parse({ listId: list.id, name: "Candles", quantity: "2", unit: "PCS" }));
    const items = (await getShoppingList(w.a, list.id))!.items;
    expect(items.map((i) => [i.name, i.quantity])).toEqual([["Rice", 3000], ["Candles", 2000]]);

    await createPurchase(w.a, purchase(w, [
      { itemId: rice, quantity: "3", unit: "KG", totalPrice: "240" },
      { newItem: { name: "Candles", categoryId: await w.category("HOUSEHOLD", "INVENTORY") }, quantity: "2", unit: "PCS", totalPrice: "40" },
    ], { shoppingItemIds: items.map((i) => i.id) }));
    expect((await getShoppingList(w.a, list.id))?.status).toBe("COMPLETED");
  });
});

it("keeps the last purchase date in step with the newest purchase", async () => {
  const rice = await item(w, "Rice");
  await createPurchase(w.a, purchase(w, [{ itemId: rice, quantity: "1", unit: "KG", totalPrice: "90" }]));
  await createPurchase(w.a, purchase(w, [{ itemId: rice, quantity: "1", unit: "KG", totalPrice: "70" }], { date: addDays(today, -9) }));
  const row = await db.inventoryItem.findUniqueOrThrow({ where: { id: rice } });
  expect([toISO(row.lastPurchaseDate), row.lastPrice?.toString()]).toEqual([today, "90"]);
});
