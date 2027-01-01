import "server-only";
import { z } from "zod";
import { addDays, monthEnd, monthOf, monthStart, todayISO, toDbDate, toISO } from "@/lib/dates";
import { formatNeed, ingredientsFor, knownFood, namesInShort, parseNeeds, raise, readsAsItself, sameFood, type Need } from "@/lib/kitchen";
import { formatPaise, toPaise } from "@/lib/money";
import { canConvert, convertMilli, fromMilli, toMilli, type UnitCode } from "@/lib/units";
import { zAmount, zBool, zDate, zId, zIdempotencyKey, zJson, zOptText, zQty, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { DomainError, notFound } from "@/server/errors";
import { assertPastDay, systemCategoryId } from "@/server/guards";
import { idempotent, insertExpense, voidLinkedExpense, zPaymentMethod, zSplit } from "@/server/services/expenses";
import { lockHousehold } from "@/server/services/households";
import { postMovements } from "@/server/services/ledger";
import { listMeals } from "@/server/services/meals";
import { activeListId, completeIfDone, OPEN } from "@/server/services/shopping";

/*
 * The simple way to run a kitchen: one list of what to buy, and one total when it is bought.
 * It shares the newest shopping list, so low stock and missing ingredients land here too.
 */

const MAX_ITEMS = 60;
export const needsSchema = z.object({
  /** Typed or tapped, such as "milk, onion 2 kg". */
  add: zOptText(3000),
  /** Names to take off. */
  drop: z.array(zText("a name", 80)).max(MAX_ITEMS).default([]),
});

/** Puts typed or tapped things on the list. Linked to tracked stock when the household tracks that product. */
async function putOnList(tx: Tx, ctx: Ctx, listId: string, needs: Need[]): Promise<void> {
  if (needs.length > MAX_ITEMS) throw new DomainError("TOO_MANY", `Add up to ${MAX_ITEMS} things at a time.`);
  const tracked = await tx.inventoryItem.findMany({ where: { householdId: ctx.householdId, active: true }, select: { id: true, name: true, unit: true } });
  const open = await tx.shoppingListItem.findMany({ where: { listId, ...OPEN } });
  for (const need of needs) {
    const stock = (unit: UnitCode) => tracked.find((t) => sameFood(t.name, need.name) && canConvert(unit, t.unit as UnitCode))?.id ?? null;
    const listed = open.find((o) => sameFood(o.name, need.name));
    if (listed) {
      const { quantity, unit } = raise({ quantity: toMilli(listed.quantity), unit: listed.unit as UnitCode }, need);
      await tx.shoppingListItem.update({ where: { id: listed.id }, data: { quantity: fromMilli(quantity), unit, checked: false, inventoryItemId: unit === listed.unit ? listed.inventoryItemId : stock(unit) } });
    } else {
      await tx.shoppingListItem.create({ data: { listId, name: need.name, quantity: fromMilli(need.quantity), unit: need.unit, inventoryItemId: stock(need.unit) } });
    }
  }
}

/** Adds and removes in one go, so a run of quick taps is a single save. */
export async function changeNeeds(ctx: Ctx, input: z.output<typeof needsSchema>): Promise<void> {
  const needs = parseNeeds(input.add ?? "");
  if (needs.length + input.drop.length === 0) throw new DomainError("NOTHING_TYPED", "Enter what you need.", "add");
  await transaction(async (tx) => {
    // Two people adding at once must not start two lists or add the same thing twice.
    await lockHousehold(tx, ctx);
    if (input.drop.length) {
      const list = await currentList(tx, ctx);
      const open = list ? await tx.shoppingListItem.findMany({ where: { listId: list.id, ...OPEN }, select: { id: true, name: true } }) : [];
      await tx.shoppingListItem.deleteMany({ where: { id: { in: open.filter((i) => input.drop.some((name) => sameFood(i.name, name))).map((i) => i.id) } } });
    }
    if (needs.length) await putOnList(tx, ctx, await activeListId(tx, ctx), needs);
  });
}

const currentList = (client: Tx, ctx: Ctx) =>
  client.shoppingList.findFirst({ where: { householdId: ctx.householdId, status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true } });

export const needQuantitySchema = z.object({ id: zId, quantity: zQty });

export async function setNeedQuantity(ctx: Ctx, input: z.output<typeof needQuantitySchema>): Promise<void> {
  const updated = await db.shoppingListItem.updateMany({
    where: { id: input.id, ...OPEN, list: { householdId: ctx.householdId } },
    data: { quantity: fromMilli(input.quantity) },
  });
  if (!updated.count) throw notFound("That thing on your list");
}

export const buySchema = z.object({
  /** What was bought from the list. */
  itemIds: zJson(z.array(zId).max(200)).optional(),
  /** Anything else that was bought, typed in. */
  extra: zOptText(400),
  /** Shopping from before, added for the record. The list and the stock stay as they are. */
  earlier: zBool,
  amount: zAmount,
  date: zDate,
  paidById: zId,
  paymentMethod: zPaymentMethod,
  split: zSplit,
  idempotencyKey: zIdempotencyKey,
});

type Bought = { id: string; listId: string; name: string; quantity: { toString(): string }; unit: string; inventoryItemId: string | null; inventoryItem: { unit: string } | null };
const withStock = { inventoryItem: { select: { unit: true } } } as const;

/** Stock changes for bought things the household also tracks. The sign is −1 when a purchase is undone. */
const stockChanges = (items: Bought[], sign: 1 | -1) =>
  items.flatMap((i) =>
    i.inventoryItemId && i.inventoryItem && canConvert(i.unit as UnitCode, i.inventoryItem.unit as UnitCode)
      ? [{
          itemId: i.inventoryItemId,
          deltaMilli: sign * convertMilli(toMilli(i.quantity), i.unit as UnitCode, i.inventoryItem.unit as UnitCode),
          type: sign > 0 ? ("PURCHASE" as const) : ("PURCHASE_CORRECTION" as const),
          reason: sign > 0 ? "Bought for the kitchen" : "Kitchen purchase undone",
        }]
      : [],
  );

/** Marks things as bought and records exactly one expense for all of them. */
export async function recordBuy(ctx: Ctx, input: z.output<typeof buySchema>, today = todayISO()): Promise<{ id: string }> {
  const { idempotencyKey } = input;
  return idempotent(
    async () => (idempotencyKey ? db.expense.findFirst({ where: { householdId: ctx.householdId, idempotencyKey }, select: { id: true } }) : null),
    () =>
      transaction(async (tx) => {
        assertPastDay(input.date, today);
        await lockHousehold(tx, ctx);
        const ids = new Set(input.earlier ? [] : input.itemIds);
        const owned = await tx.shoppingListItem.findMany({ where: { id: { in: [...ids] }, list: { householdId: ctx.householdId } }, select: { listId: true } });
        if (owned.length !== ids.size) throw new DomainError("LIST_CHANGED", "The list has changed since you opened it. Close this and try again.");

        const extras = parseNeeds(input.extra ?? "");
        if (ids.size + extras.length === 0) throw new DomainError("NOTHING_CHOSEN", "Choose or type what you bought.", "extra");
        if (extras.length && !input.earlier) {
          const listId = owned[0]?.listId ?? (await activeListId(tx, ctx));
          await putOnList(tx, ctx, listId, extras);
          const open = await tx.shoppingListItem.findMany({ where: { listId, ...OPEN }, select: { id: true, name: true } });
          for (const item of open) if (extras.some((e) => sameFood(e.name, item.name))) ids.add(item.id);
        }

        const items = await tx.shoppingListItem.findMany({ where: { id: { in: [...ids] } }, include: withStock, orderBy: { createdAt: "asc" } });
        const bought = input.earlier ? extras : items.map((i) => ({ name: i.name, quantity: toMilli(i.quantity), unit: i.unit as UnitCode }));
        const title = namesInShort(bought.map((i) => i.name));
        const expenseId = await insertExpense(tx, ctx, {
          title,
          amount: input.amount,
          categoryId: await systemCategoryId(tx, ctx, "EXPENSE", "GROCERIES"),
          date: input.date,
          paidById: input.paidById,
          paymentMethod: input.paymentMethod,
          description: bought.map((i) => `${i.name} ${formatNeed(i.quantity, i.unit)}`).join(", ").slice(0, 1000),
          split: input.split,
          // Nothing else depends on it, so it can be corrected like any expense.
          source: "MANUAL",
          idempotencyKey,
        });
        const { count } = await tx.shoppingListItem.updateMany({ where: { id: { in: [...ids] }, ...OPEN }, data: { checked: true, expenseId } });
        if (count !== ids.size) throw new DomainError("ALREADY_BOUGHT", "Some of this is already marked as bought. Close this to see the latest list.");
        await postMovements(tx, ctx, stockChanges(items, 1));
        await completeIfDone(tx, items.map((i) => i.listId));
        await audit(tx, ctx, { action: "kitchen.bought", entityType: "Expense", entityId: expenseId, summary: `Bought ${title} for ${formatPaise(input.amount)}` });
        return { id: expenseId };
      }),
  );
}

/** Removes the expense, and puts what came from the list back on it. */
export async function undoBuy(ctx: Ctx, expenseId: string): Promise<void> {
  await transaction(async (tx) => {
    await lockHousehold(tx, ctx);
    const expense = await tx.expense.findFirst({
      where: { id: expenseId, householdId: ctx.householdId, voidedAt: null, source: "MANUAL", OR: [{ shoppingItems: { some: {} } }, { category: { systemKey: "GROCERIES" } }] },
      include: { shoppingItems: { include: withStock, orderBy: { createdAt: "asc" } } },
    });
    if (!expense) throw notFound("That purchase");
    const items = expense.shoppingItems;
    await voidLinkedExpense(tx, ctx, expenseId, "Kitchen purchase undone");
    await audit(tx, ctx, { action: "kitchen.undone", entityType: "Expense", entityId: expenseId, summary: `Undid buying ${expense.title} (${formatPaise(toPaise(expense.amount))})` });
    if (items.length === 0) return;
    await postMovements(tx, ctx, stockChanges(items, -1), { allowNegative: true });

    // With nothing new started since, the same list simply opens again.
    const listId = (await currentList(tx, ctx))?.id ?? items[0].listId;
    await tx.shoppingList.update({ where: { id: listId }, data: { status: "ACTIVE" } });
    const waiting = (await tx.shoppingListItem.findMany({ where: { listId, ...OPEN }, select: { name: true } })).map((i) => i.name);
    for (const item of items) {
      if (waiting.some((name) => sameFood(name, item.name))) await tx.shoppingListItem.delete({ where: { id: item.id } });
      else await tx.shoppingListItem.update({ where: { id: item.id }, data: { listId, expenseId: null, checked: false } });
    }
    await tx.shoppingList.deleteMany({ where: { id: { in: items.map((i) => i.listId) }, status: "COMPLETED", items: { none: {} } } });
  });
}

// ── Reads ──

/** What is still to buy on the current list. */
export async function listNeeds(ctx: Ctx) {
  const list = await currentList(db, ctx);
  if (!list) return [];
  const items = await db.shoppingListItem.findMany({ where: { listId: list.id, ...OPEN }, orderBy: [{ createdAt: "asc" }, { name: "asc" }] });
  return items.map((i) => ({ id: i.id, name: i.name, quantity: toMilli(i.quantity), unit: i.unit as UnitCode, checked: i.checked }));
}
export type NeedDTO = Awaited<ReturnType<typeof listNeeds>>[number];

const groceries = (ctx: Ctx, month: string) => ({
  householdId: ctx.householdId,
  voidedAt: null,
  category: { systemKey: "GROCERIES" },
  expenseDate: { gte: toDbDate(monthStart(month)), lte: toDbDate(monthEnd(month)) },
});

/** Everything spent on groceries in a month, however it was recorded. */
export async function grocerySpend(ctx: Ctx, month: string): Promise<number> {
  return toPaise((await db.expense.aggregate({ where: groceries(ctx, month), _sum: { amount: true } }))._sum.amount);
}

/** The list as it is now, with what was bought in the chosen month. */
export async function getKitchen(ctx: Ctx, today = todayISO(), month = monthOf(today)) {
  const [needs, spent, bought, meals, history] = await Promise.all([
    listNeeds(ctx),
    grocerySpend(ctx, month),
    db.expense.findMany({
      where: groceries(ctx, month),
      include: { paidBy: { select: { displayName: true } }, purchase: { select: { id: true } }, _count: { select: { shoppingItems: true } } },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    listMeals(ctx, today, addDays(today, 1)),
    db.shoppingListItem.findMany({
      where: { list: { householdId: ctx.householdId }, NOT: OPEN },
      select: { name: true },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
  ]);
  const dishes = [...new Set(meals.filter((m) => !m.cooked).flatMap((m) => m.dishes.map((d) => d.name)))];
  const counts = new Map<string, number>();
  for (const { name } of history) if (!knownFood(name) && readsAsItself(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return {
    needs,
    spent,
    bought: bought.map((e) => ({
      id: e.id,
      title: e.title,
      amount: toPaise(e.amount),
      date: toISO(e.expenseDate),
      by: e.paidBy.displayName,
      purchaseId: e.purchase?.id ?? null,
      canUndo: e.source === "MANUAL",
      fromList: e._count.shoppingItems > 0,
    })),
    cooking: { dishes, foods: ingredientsFor(dishes) },
    /** Things this household buys that are not on the built-in list, most often first. */
    own: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([name]) => name),
  };
}
