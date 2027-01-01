"use server";

import { z } from "zod";
import { monthOf } from "@/lib/dates";
import { zBool, zDate, zId, zOptId } from "@/lib/validation";
import { defineAction } from "@/server/action";
import { attachFiles } from "@/server/services/documents";
import * as inventory from "@/server/services/inventory";
import * as kitchen from "@/server/services/kitchen";
import * as meals from "@/server/services/meals";
import * as purchases from "@/server/services/purchases";
import * as shopping from "@/server/services/shopping";

const byId = z.object({ id: zId });

// The simple kitchen list
export const changeNeeds = defineAction(kitchen.needsSchema, kitchen.changeNeeds);
export const setNeedQuantity = defineAction(kitchen.needQuantitySchema, kitchen.setNeedQuantity);
export const recordBuy = defineAction(kitchen.buySchema, async (ctx, input) => {
  await kitchen.recordBuy(ctx, input);
  return { month: monthOf(input.date) };
});
export const undoBuy = defineAction(byId, (ctx, { id }) => kitchen.undoBuy(ctx, id));

// Inventory
export const saveItem = defineAction(inventory.itemSchema.extend({ id: zOptId }), async (ctx, { id, ...input }) => {
  if (!id) return inventory.createItem(ctx, input);
  await inventory.updateItem(ctx, id, input);
  return { id };
});
export const setItemActive = defineAction(byId.extend({ active: z.boolean() }), (ctx, { id, active }) =>
  inventory.setItemActive(ctx, id, active),
);
export const changeStock = defineAction(inventory.stockChangeSchema, inventory.changeStock);

// Purchases
export const savePurchase = defineAction(purchases.purchaseSchema.extend({ id: zOptId }), async (ctx, { id, ...input }, files) => {
  let purchaseId = id;
  let expenseId: string | undefined;
  if (purchaseId) {
    await purchases.updatePurchase(ctx, purchaseId, input);
    if (files.length) expenseId = (await purchases.getPurchase(ctx, purchaseId))?.expense.id;
  } else {
    ({ id: purchaseId, expenseId } = await purchases.createPurchase(ctx, input));
  }
  const warning = await attachFiles(ctx, files, "GROCERY_RECEIPT", `Receipt: ${input.storeName}`, { expenseId });
  return { id: purchaseId, warning };
});
export const voidPurchase = defineAction(byId.extend({ allowNegative: zBool }), (ctx, { id, allowNegative }) =>
  purchases.voidPurchase(ctx, id, allowNegative),
);

// Shopping lists
export const createShoppingList = defineAction(shopping.listSchema, shopping.createList);
export const setShoppingListStatus = defineAction(byId.extend({ status: z.enum(["ACTIVE", "COMPLETED", "ARCHIVED"]) }), (ctx, input) =>
  shopping.setListStatus(ctx, input.id, input.status),
);
export const addShoppingItem = defineAction(shopping.listItemSchema, shopping.addListItem);
export const checkShoppingItem = defineAction(byId.extend({ checked: z.boolean() }), (ctx, { id, checked }) =>
  shopping.setItemChecked(ctx, id, checked),
);
export const removeShoppingItem = defineAction(byId, (ctx, { id }) => shopping.removeListItem(ctx, id));
export const addLowStockToList = defineAction(z.object({ listId: zOptId }), (ctx, { listId }) => shopping.addLowStock(ctx, listId));
export const addMissingToList = defineAction(z.object({ from: zDate, to: zDate, listId: zOptId }), (ctx, { from, to, listId }) =>
  shopping.addMissingIngredients(ctx, from, to, listId),
);
export const addItemToList = defineAction(byId, (ctx, { id }) => shopping.addItemToActiveList(ctx, id));

// Meals
export const saveMeal = defineAction(meals.mealSchema.extend({ id: zOptId }), (ctx, { id, ...input }) => meals.saveMeal(ctx, id, input));
export const planDay = defineAction(meals.dayPlanSchema, meals.planDay);
export const repeatLastWeek = defineAction(z.object({ from: zDate }), (ctx, { from }) => meals.repeatLastWeek(ctx, from));
export const deleteMeal = defineAction(byId, (ctx, { id }) => meals.deleteMeal(ctx, id));
export const copyMeal = defineAction(meals.copyMealSchema, meals.copyMeal);
export const confirmMeal = defineAction(meals.consumeSchema, meals.confirmMeal);
export const undoMeal = defineAction(byId, (ctx, { id }) => meals.undoMeal(ctx, id));
