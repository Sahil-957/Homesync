import "server-only";
import { z } from "zod";
import type { ShoppingItemSource } from "@/generated/prisma/enums";
import { convertMilli, canConvert, fromMilli, toMilli, type UnitCode } from "@/lib/units";
import { zId, zOptId, zQty, zText, zUnit } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { notFound } from "@/server/errors";
import { listItems } from "@/server/services/inventory";
import { getRequirements } from "@/server/services/meals";

export const listSchema = z.object({ name: zText("a list name", 60) });

export async function createList(ctx: Ctx, input: z.output<typeof listSchema>): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const list = await tx.shoppingList.create({ data: { householdId: ctx.householdId, name: input.name }, select: { id: true } });
    await audit(tx, ctx, {
      action: "shopping_list.created",
      entityType: "ShoppingList",
      entityId: list.id,
      summary: `Created the shopping list “${input.name}”`,
    });
    return list;
  });
}

async function ownList(tx: Tx, ctx: Ctx, id: string) {
  const list = await tx.shoppingList.findFirst({ where: { id, householdId: ctx.householdId } });
  if (!list) throw notFound("That shopping list");
  return list;
}

/** The newest active list, created on demand. */
export async function activeListId(tx: Tx, ctx: Ctx): Promise<string> {
  const list = await tx.shoppingList.findFirst({
    where: { householdId: ctx.householdId, status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
  });
  if (list) return list.id;
  return (await tx.shoppingList.create({ data: { householdId: ctx.householdId, name: "Shopping list" } })).id;
}

export async function setListStatus(ctx: Ctx, id: string, status: "ACTIVE" | "COMPLETED" | "ARCHIVED"): Promise<void> {
  const updated = await db.shoppingList.updateMany({ where: { id, householdId: ctx.householdId }, data: { status } });
  if (!updated.count) throw notFound("That shopping list");
}

export const listItemSchema = z.object({
  listId: zId,
  inventoryItemId: zOptId,
  name: zText("an item name", 80),
  quantity: zQty,
  unit: zUnit,
});

export async function addListItem(ctx: Ctx, input: z.output<typeof listItemSchema>): Promise<void> {
  await transaction(async (tx) => {
    await ownList(tx, ctx, input.listId);
    await mergeItems(tx, ctx, input.listId, "MANUAL", [
      { inventoryItemId: input.inventoryItemId, name: input.name, quantity: input.quantity, unit: input.unit, add: true },
    ]);
  });
}

/** Still to buy: neither on an itemised bill nor part of a purchase with one total. */
export const OPEN = { purchaseId: null, expenseId: null } as const;

type Wanted = { inventoryItemId?: string; name: string; quantity: number; unit: UnitCode; add?: boolean };

/**
 * Adds items without repeating a product already on the list. Suggestions raise
 * the quantity to what is needed; manual entries add to it.
 */
async function mergeItems(tx: Tx, ctx: Ctx, listId: string, source: ShoppingItemSource, wanted: Wanted[]): Promise<number> {
  const linked = wanted.flatMap((w) => (w.inventoryItemId ? [w.inventoryItemId] : []));
  if (linked.length) {
    const owned = await tx.inventoryItem.count({ where: { householdId: ctx.householdId, id: { in: linked } } });
    if (owned !== new Set(linked).size) throw notFound("An inventory item");
  }
  const existing = await tx.shoppingListItem.findMany({ where: { listId, ...OPEN } });
  let changed = 0;
  for (const want of wanted) {
    const match = existing.find(
      (e) =>
        canConvert(want.unit, e.unit) &&
        (want.inventoryItemId ? e.inventoryItemId === want.inventoryItemId : e.name.toLowerCase() === want.name.toLowerCase()),
    );
    if (!match) {
      await tx.shoppingListItem.create({
        data: { listId, inventoryItemId: want.inventoryItemId, name: want.name, quantity: fromMilli(want.quantity), unit: want.unit, source },
      });
      changed += 1;
      continue;
    }
    const current = toMilli(match.quantity);
    const needed = convertMilli(want.quantity, want.unit, match.unit);
    const next = want.add ? current + needed : Math.max(current, needed);
    if (next !== current) {
      await tx.shoppingListItem.update({ where: { id: match.id }, data: { quantity: fromMilli(next), checked: false } });
      changed += 1;
    }
  }
  return changed;
}

export async function addLowStock(ctx: Ctx, listId?: string): Promise<{ listId: string; added: number }> {
  const low = (await listItems(ctx)).filter((item) => item.status !== "OK" && (item.min > 0 || item.lastPurchaseDate));
  return addSuggestions(ctx, listId, "LOW_STOCK", low.map((i) => ({ inventoryItemId: i.id, name: i.name, quantity: i.suggested, unit: i.unit })));
}

export async function addMissingIngredients(ctx: Ctx, from: string, to: string, listId?: string): Promise<{ listId: string; added: number }> {
  const missing = (await getRequirements(ctx, from, to)).filter((r) => r.missingMilli > 0);
  return addSuggestions(ctx, listId, "MEAL_PLAN", missing.map((r) => ({ inventoryItemId: r.itemId, name: r.name, quantity: r.missingMilli, unit: r.unit })));
}

async function addSuggestions(ctx: Ctx, listId: string | undefined, source: ShoppingItemSource, wanted: Wanted[]) {
  return transaction(async (tx) => {
    const id = listId ? (await ownList(tx, ctx, listId)).id : await activeListId(tx, ctx);
    return { listId: id, added: await mergeItems(tx, ctx, id, source, wanted) };
  });
}

export async function addItemToActiveList(ctx: Ctx, itemId: string): Promise<{ listId: string; added: number }> {
  const item = (await listItems(ctx)).find((i) => i.id === itemId);
  if (!item) throw notFound("That item");
  return addSuggestions(ctx, undefined, "MANUAL", [{ inventoryItemId: item.id, name: item.name, quantity: item.suggested, unit: item.unit }]);
}

export async function setItemChecked(ctx: Ctx, id: string, checked: boolean): Promise<void> {
  const updated = await db.shoppingListItem.updateMany({
    where: { id, ...OPEN, list: { householdId: ctx.householdId } },
    data: { checked },
  });
  if (!updated.count) throw notFound("That shopping list item");
}

export async function removeListItem(ctx: Ctx, id: string): Promise<void> {
  const removed = await db.shoppingListItem.deleteMany({ where: { id, ...OPEN, list: { householdId: ctx.householdId } } });
  if (!removed.count) throw notFound("That shopping list item");
}

/** Closes lists that have nothing left to buy. */
export async function completeIfDone(tx: Tx, listIds: string[]): Promise<void> {
  for (const listId of new Set(listIds)) {
    const open = await tx.shoppingListItem.count({ where: { listId, ...OPEN } });
    if (open === 0) await tx.shoppingList.update({ where: { id: listId }, data: { status: "COMPLETED" } });
  }
}

export async function listShoppingLists(ctx: Ctx) {
  const rows = await db.shoppingList.findMany({
    where: { householdId: ctx.householdId, status: { not: "ARCHIVED" } },
    include: { items: { select: { checked: true, purchaseId: true, expenseId: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 50,
  });
  return rows.map((l) => ({
    id: l.id,
    name: l.name,
    status: l.status,
    createdAt: l.createdAt.toISOString(),
    total: l.items.length,
    done: l.items.filter((i) => i.checked || i.purchaseId || i.expenseId).length,
  }));
}

export async function getShoppingList(ctx: Ctx, id: string) {
  const list = await db.shoppingList.findFirst({
    where: { id, householdId: ctx.householdId },
    include: { items: { include: { inventoryItem: { select: { category: { select: { name: true } } } } }, orderBy: { createdAt: "asc" } } },
  });
  if (!list) return null;
  return {
    id: list.id,
    name: list.name,
    status: list.status,
    items: list.items.map((i) => ({
      id: i.id,
      inventoryItemId: i.inventoryItemId,
      name: i.name,
      category: i.inventoryItem?.category.name ?? "Other",
      quantity: toMilli(i.quantity),
      unit: i.unit as UnitCode,
      checked: i.checked,
      source: i.source,
      purchased: Boolean(i.purchaseId || i.expenseId),
    })),
  };
}
export type ShoppingListDTO = NonNullable<Awaited<ReturnType<typeof getShoppingList>>>;
