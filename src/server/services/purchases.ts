import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { toDbDate, toISO } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { canConvert, convertMilli, fromMilli, toMilli, unitLabel, type UnitCode } from "@/lib/units";
import { zBool, zDate, zId, zIdempotencyKey, zJson, zMoney, zOptText, zQty, zText, zUnit } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { DomainError, notFound } from "@/server/errors";
import { assertMembers, systemCategoryId } from "@/server/guards";
import { expenseInclude, idempotent, insertExpense, rewriteExpense, toExpenseDTO, voidLinkedExpense, zPaymentMethod, zSplit } from "@/server/services/expenses";
import { insertItem } from "@/server/services/inventory";
import { postMovements } from "@/server/services/ledger";

const lineSchema = z
  .object({
    itemId: zId.optional(),
    /** For a product that is not in the inventory yet. */
    newItem: z.object({ name: zText("a product name", 80), categoryId: zId }).optional(),
    brand: zOptText(60),
    quantity: zQty,
    unit: zUnit,
    totalPrice: zMoney,
    expiryDate: z.preprocess((v) => v || undefined, zDate.optional()),
  })
  .refine((l) => l.itemId || l.newItem, { message: "Choose a product for every line." });

export const purchaseSchema = z.object({
  storeName: zText("the store name", 80),
  date: zDate,
  purchasedById: zId,
  paymentMethod: zPaymentMethod,
  discount: zMoney.optional().transform((v) => v ?? 0),
  extraCharges: zMoney.optional().transform((v) => v ?? 0),
  notes: zOptText(),
  split: zSplit,
  lines: zJson(z.array(lineSchema, { error: "Add at least one product." }).min(1, "Add at least one product.").max(100)),
  shoppingItemIds: zJson(z.array(zId)).optional(),
  allowNegative: zBool,
  idempotencyKey: zIdempotencyKey,
});
export type PurchaseInput = z.output<typeof purchaseSchema>;

type ResolvedLine = {
  itemId: string;
  name: string;
  isSupply: boolean;
  brand?: string;
  quantity: number;
  unit: UnitCode;
  totalPrice: number;
  stockQuantity: number;
  expiryDate?: string;
};

/** Creates new products, checks ownership and converts quantities into each item's unit. */
async function resolveLines(tx: Tx, ctx: Ctx, input: PurchaseInput): Promise<ResolvedLine[]> {
  const created = new Map<string, string>();
  const ids: string[] = [];
  for (const line of input.lines) {
    if (line.itemId) {
      ids.push(line.itemId);
      continue;
    }
    const { name, categoryId } = line.newItem!;
    const key = name.toLowerCase();
    if (!created.has(key)) created.set(key, await insertItem(tx, ctx, { name, categoryId, unit: line.unit }));
    ids.push(created.get(key)!);
  }
  const items = await tx.inventoryItem.findMany({
    where: { householdId: ctx.householdId, id: { in: ids } },
    include: { category: { select: { isSupply: true } } },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  return input.lines.map((line, index) => {
    const item = byId.get(ids[index]);
    if (!item) throw notFound("One of the products");
    if (!canConvert(line.unit, item.unit)) {
      throw new DomainError("UNIT_MISMATCH", `${item.name} is tracked in ${unitLabel(item.unit)}, so it cannot be bought in ${unitLabel(line.unit)}.`, "lines");
    }
    const stockQuantity = convertMilli(line.quantity, line.unit, item.unit);
    if (stockQuantity <= 0) throw new DomainError("QUANTITY_TOO_SMALL", `The quantity of ${item.name} is too small to track.`, "lines");
    return {
      itemId: item.id,
      name: item.name,
      isSupply: item.category.isSupply,
      brand: line.brand,
      quantity: line.quantity,
      unit: line.unit,
      totalPrice: line.totalPrice,
      stockQuantity,
      expiryDate: line.expiryDate,
    };
  });
}

function totals(input: PurchaseInput) {
  const itemsTotal = input.lines.reduce((sum, l) => sum + l.totalPrice, 0);
  const total = itemsTotal - input.discount + input.extraCharges;
  if (total <= 0) throw new DomainError("INVALID_AMOUNT", "The bill total must be more than zero. Check the prices and discount.");
  return { itemsTotal, total };
}

const purchaseData = (input: PurchaseInput, sums: ReturnType<typeof totals>) => ({
  storeName: input.storeName,
  purchaseDate: toDbDate(input.date),
  purchasedById: input.purchasedById,
  paymentMethod: input.paymentMethod,
  itemsTotal: fromPaise(sums.itemsTotal),
  discount: fromPaise(input.discount),
  extraCharges: fromPaise(input.extraCharges),
  totalAmount: fromPaise(sums.total),
  notes: input.notes ?? null,
});

/** Writes the bill lines and one price-history point per line. */
async function insertLines(tx: Tx, ctx: Ctx, purchaseId: string, input: PurchaseInput, lines: ResolvedLine[]) {
  for (const [sortOrder, line] of lines.entries()) {
    await tx.groceryPurchaseItem.create({
      data: {
        purchaseId,
        itemId: line.itemId,
        productName: line.name,
        brand: line.brand,
        quantity: fromMilli(line.quantity),
        unit: line.unit,
        // Paise per thousandth × 1000 ÷ 100 gives rupees per unit.
        unitPrice: ((line.totalPrice * 10) / line.quantity).toFixed(2),
        totalPrice: fromPaise(line.totalPrice),
        stockQuantity: fromMilli(line.stockQuantity),
        sortOrder,
        price: {
          create: {
            householdId: ctx.householdId,
            itemId: line.itemId,
            purchaseId,
            storeName: input.storeName,
            unitPrice: ((line.totalPrice * 10) / line.stockQuantity).toFixed(4),
            purchasedOn: toDbDate(input.date),
          },
        },
      },
    });
  }
}

/** Keeps each item's last price and purchase date equal to its newest valid purchase. */
async function refreshLastPurchase(tx: Tx, itemIds: string[]) {
  for (const itemId of new Set(itemIds)) {
    const latest = await tx.itemPriceHistory.findFirst({
      where: { itemId, purchase: { voidedAt: null } },
      orderBy: [{ purchasedOn: "desc" }, { createdAt: "desc" }],
    });
    await tx.inventoryItem.update({
      where: { id: itemId },
      data: latest
        ? { lastPrice: latest.unitPrice.toFixed(2), lastPurchaseDate: latest.purchasedOn }
        : { lastPurchaseDate: null },
    });
  }
}

/**
 * Tracks the earliest expiry while older stock remains, otherwise the new batch's.
 * A date that had already passed on the day of shopping belongs to food that is gone,
 * even if nobody recorded using it up.
 */
async function applyExpiry(tx: Tx, lines: ResolvedLine[], stockBefore: Map<string, number>, purchaseDate: string) {
  for (const line of lines) {
    if (!line.expiryDate) continue;
    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: line.itemId }, select: { expiryDate: true } });
    const current = toISO(item.expiryDate);
    const keepOlder = current && current >= purchaseDate && current < line.expiryDate && (stockBefore.get(line.itemId) ?? 0) > 0;
    if (!keepOlder) await tx.inventoryItem.update({ where: { id: line.itemId }, data: { expiryDate: toDbDate(line.expiryDate) } });
  }
}

const quantitiesByItem = (lines: { itemId: string; stockQuantity: number }[]) => {
  const map = new Map<string, number>();
  for (const line of lines) map.set(line.itemId, (map.get(line.itemId) ?? 0) + line.stockQuantity);
  return map;
};

const expenseDetails = async (tx: Tx, ctx: Ctx, input: PurchaseInput, lines: ResolvedLine[], total: number) => ({
  title: `Groceries from ${input.storeName}`,
  amount: total,
  categoryId: await systemCategoryId(tx, ctx, "EXPENSE", lines.every((l) => l.isSupply) ? "SUPPLIES" : "GROCERIES"),
  date: input.date,
  paidById: input.purchasedById,
  paymentMethod: input.paymentMethod,
  description: input.notes,
  split: input.split,
});

/**
 * Records a purchase as one atomic operation: the bill, its lines, stock,
 * movements, price history and exactly one linked expense.
 */
export async function createPurchase(ctx: Ctx, input: PurchaseInput): Promise<{ id: string; expenseId: string }> {
  const { idempotencyKey } = input;
  return idempotent(
    async () =>
      idempotencyKey
        ? db.groceryPurchase.findFirst({
            where: { householdId: ctx.householdId, idempotencyKey },
            select: { id: true, expenseId: true },
          })
        : null,
    () =>
      transaction(async (tx) => {
        const sums = totals(input);
        await assertMembers(tx, ctx, [input.purchasedById]);
        const lines = await resolveLines(tx, ctx, input);
        const expenseId = await insertExpense(tx, ctx, {
          ...(await expenseDetails(tx, ctx, input, lines, sums.total)),
          source: "PURCHASE",
        });
        const purchase = await tx.groceryPurchase.create({
          data: { householdId: ctx.householdId, ...purchaseData(input, sums), expenseId, idempotencyKey },
          select: { id: true },
        });
        await insertLines(tx, ctx, purchase.id, input, lines);

        const added = quantitiesByItem(lines);
        const after = await postMovements(
          tx,
          ctx,
          [...added].map(([itemId, deltaMilli]) => ({
            itemId,
            deltaMilli,
            type: "PURCHASE" as const,
            reason: `Bought from ${input.storeName}`,
            purchaseId: purchase.id,
          })),
        );
        await applyExpiry(tx, lines, new Map([...added].map(([id, qty]) => [id, after.get(id)! - qty])), input.date);
        await refreshLastPurchase(tx, lines.map((l) => l.itemId));
        await closeShoppingItems(tx, ctx, purchase.id, input.shoppingItemIds ?? []);
        await audit(tx, ctx, {
          action: "purchase.created",
          entityType: "GroceryPurchase",
          entityId: purchase.id,
          summary: `Recorded a purchase of ${lines.length} ${lines.length === 1 ? "item" : "items"} from ${input.storeName} for ${formatPaise(sums.total)}`,
          metadata: { expenseId },
        });
        return { id: purchase.id, expenseId };
      }),
  );
}

async function closeShoppingItems(tx: Tx, ctx: Ctx, purchaseId: string, ids: string[]) {
  if (ids.length === 0) return;
  const owned = { id: { in: ids }, list: { householdId: ctx.householdId } };
  const items = await tx.shoppingListItem.findMany({ where: owned, select: { listId: true } });
  await tx.shoppingListItem.updateMany({ where: owned, data: { checked: true, purchaseId } });
  for (const listId of new Set(items.map((i) => i.listId))) {
    const open = await tx.shoppingListItem.count({ where: { listId, purchaseId: null } });
    if (open === 0) await tx.shoppingList.update({ where: { id: listId }, data: { status: "COMPLETED" } });
  }
}

async function lockPurchase(tx: Tx, ctx: Ctx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "GroceryPurchase" WHERE "id" = ${id}::uuid AND "householdId" = ${ctx.householdId}::uuid FOR UPDATE`;
  const purchase = await tx.groceryPurchase.findFirst({ where: { id, householdId: ctx.householdId }, include: { items: true } });
  if (!purchase) throw notFound("That purchase");
  if (purchase.voidedAt) throw new DomainError("VOIDED", "This purchase was removed and can no longer be changed.");
  return { ...purchase, items: purchase.items.map((i) => ({ itemId: i.itemId, stockQuantity: toMilli(i.stockQuantity) })) };
}

/** Rewrites a purchase. Stock moves only by the difference, and the same expense is updated. */
export async function updatePurchase(ctx: Ctx, id: string, input: PurchaseInput): Promise<void> {
  await transaction(async (tx) => {
    const purchase = await lockPurchase(tx, ctx, id);
    const sums = totals(input);
    await assertMembers(tx, ctx, [input.purchasedById]);
    const lines = await resolveLines(tx, ctx, input);

    const before = quantitiesByItem(purchase.items);
    const after = quantitiesByItem(lines);
    const affected = [...new Set([...before.keys(), ...after.keys()])];
    await postMovements(
      tx,
      ctx,
      affected.map((itemId) => ({
        itemId,
        deltaMilli: (after.get(itemId) ?? 0) - (before.get(itemId) ?? 0),
        type: "PURCHASE_CORRECTION" as const,
        reason: "Purchase edited",
        purchaseId: id,
      })),
      { allowNegative: input.allowNegative },
    );
    await tx.groceryPurchaseItem.deleteMany({ where: { purchaseId: id } });
    await tx.groceryPurchase.update({ where: { id }, data: purchaseData(input, sums) });
    await insertLines(tx, ctx, id, input, lines);
    await rewriteExpense(tx, ctx, purchase.expenseId, await expenseDetails(tx, ctx, input, lines, sums.total));
    await refreshLastPurchase(tx, affected);
    await audit(tx, ctx, {
      action: "purchase.updated",
      entityType: "GroceryPurchase",
      entityId: id,
      summary: `Edited the purchase from ${input.storeName}, now ${formatPaise(sums.total)}`,
      metadata: { before: { total: purchase.totalAmount.toString(), storeName: purchase.storeName } },
    });
  });
}

/** Cancels a purchase: takes its stock back out and voids its expense. */
export async function voidPurchase(ctx: Ctx, id: string, allowNegative = false): Promise<void> {
  await transaction(async (tx) => {
    const purchase = await lockPurchase(tx, ctx, id);
    await postMovements(
      tx,
      ctx,
      [...quantitiesByItem(purchase.items)].map(([itemId, quantity]) => ({
        itemId,
        deltaMilli: -quantity,
        type: "PURCHASE_CORRECTION" as const,
        reason: "Purchase removed",
        purchaseId: id,
      })),
      { allowNegative },
    );
    await tx.groceryPurchase.update({ where: { id }, data: { voidedAt: new Date() } });
    await voidLinkedExpense(tx, ctx, purchase.expenseId, "Purchase removed");
    await refreshLastPurchase(tx, purchase.items.map((i) => i.itemId));
    await audit(tx, ctx, {
      action: "purchase.voided",
      entityType: "GroceryPurchase",
      entityId: id,
      summary: `Removed the purchase from ${purchase.storeName} (${formatPaise(toPaise(purchase.totalAmount))})`,
    });
  });
}

// ── Reads ──

export async function listPurchases(ctx: Ctx, filters: { q?: string; from?: string; to?: string; take?: number } = {}) {
  const where: Prisma.GroceryPurchaseWhereInput = {
    householdId: ctx.householdId,
    voidedAt: null,
    ...(filters.q && {
      OR: [
        { storeName: { contains: filters.q, mode: "insensitive" } },
        { items: { some: { productName: { contains: filters.q, mode: "insensitive" } } } },
      ],
    }),
    ...((filters.from || filters.to) && {
      purchaseDate: {
        ...(filters.from && { gte: toDbDate(filters.from) }),
        ...(filters.to && { lte: toDbDate(filters.to) }),
      },
    }),
  };
  const rows = await db.groceryPurchase.findMany({
    where,
    include: {
      purchasedBy: { select: { displayName: true } },
      items: { select: { productName: true }, orderBy: { sortOrder: "asc" } },
    },
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
    take: filters.take ?? 100,
  });
  return rows.map((p) => ({
    id: p.id,
    storeName: p.storeName,
    date: toISO(p.purchaseDate),
    by: p.purchasedBy.displayName,
    total: toPaise(p.totalAmount),
    products: p.items.map((i) => i.productName),
  }));
}
export type PurchaseListItem = Awaited<ReturnType<typeof listPurchases>>[number];

export async function getPurchase(ctx: Ctx, id: string) {
  const p = await db.groceryPurchase.findFirst({
    where: { id, householdId: ctx.householdId },
    include: {
      purchasedBy: { select: { displayName: true } },
      items: { include: { item: { select: { unit: true, name: true } } }, orderBy: { sortOrder: "asc" } },
      expense: { include: expenseInclude },
    },
  });
  if (!p) return null;
  return {
    id: p.id,
    storeName: p.storeName,
    date: toISO(p.purchaseDate),
    purchasedById: p.purchasedById,
    by: p.purchasedBy.displayName,
    paymentMethod: p.paymentMethod,
    itemsTotal: toPaise(p.itemsTotal),
    discount: toPaise(p.discount),
    extraCharges: toPaise(p.extraCharges),
    total: toPaise(p.totalAmount),
    notes: p.notes,
    voided: Boolean(p.voidedAt),
    expense: toExpenseDTO(p.expense),
    items: p.items.map((i) => ({
      id: i.id,
      itemId: i.itemId,
      name: i.item.name,
      itemUnit: i.item.unit as UnitCode,
      brand: i.brand,
      quantity: toMilli(i.quantity),
      unit: i.unit as UnitCode,
      unitPrice: toPaise(i.unitPrice),
      total: toPaise(i.totalPrice),
    })),
  };
}
export type PurchaseDTO = NonNullable<Awaited<ReturnType<typeof getPurchase>>>;

export async function listStores(ctx: Ctx): Promise<string[]> {
  const rows = await db.groceryPurchase.groupBy({
    by: ["storeName"],
    where: { householdId: ctx.householdId, voidedAt: null },
    _count: true,
    orderBy: { _count: { storeName: "desc" } },
    take: 30,
  });
  return rows.map((r) => r.storeName);
}

// ── Price tracking ──

export type PriceStats = {
  current: number;
  previous: number | null;
  lowest: number;
  highest: number;
  average: number;
  /** Percentage change from the previous purchase. */
  change: number | null;
};

/** `prices` is oldest first, in paise per item unit. */
export function priceStats(prices: number[]): PriceStats | null {
  if (prices.length === 0) return null;
  const current = prices[prices.length - 1];
  const previous = prices.length > 1 ? prices[prices.length - 2] : null;
  return {
    current,
    previous,
    lowest: Math.min(...prices),
    highest: Math.max(...prices),
    average: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
    change: previous ? Math.round(((current - previous) / previous) * 1000) / 10 : null,
  };
}

const validPrices = (ctx: Ctx, itemId?: string) =>
  db.itemPriceHistory.findMany({
    where: { householdId: ctx.householdId, itemId, purchase: { voidedAt: null } },
    include: { item: { select: { name: true, unit: true } } },
    orderBy: [{ purchasedOn: "asc" }, { createdAt: "asc" }],
  });

export async function getItemPrices(ctx: Ctx, itemId: string) {
  const rows = (await validPrices(ctx, itemId)).map((r) => ({
    date: toISO(r.purchasedOn),
    store: r.storeName,
    price: toPaise(r.unitPrice),
    purchaseId: r.purchaseId,
  }));
  const stores = new Map<string, typeof rows>();
  for (const row of rows) stores.set(row.store, [...(stores.get(row.store) ?? []), row]);
  return {
    history: rows,
    stats: priceStats(rows.map((r) => r.price)),
    stores: [...stores]
      .map(([store, entries]) => ({
        store,
        purchases: entries.length,
        latest: entries[entries.length - 1].price,
        latestDate: entries[entries.length - 1].date,
        average: priceStats(entries.map((e) => e.price))!.average,
      }))
      .sort((a, b) => a.average - b.average),
  };
}

export async function getPriceOverview(ctx: Ctx) {
  const groups = new Map<string, { name: string; unit: UnitCode; prices: number[]; lastDate: string }>();
  for (const row of await validPrices(ctx)) {
    const group = groups.get(row.itemId) ?? { name: row.item.name, unit: row.item.unit as UnitCode, prices: [], lastDate: "" };
    group.prices.push(toPaise(row.unitPrice));
    group.lastDate = toISO(row.purchasedOn);
    groups.set(row.itemId, group);
  }
  return [...groups]
    .map(([itemId, g]) => ({ itemId, name: g.name, unit: g.unit, count: g.prices.length, lastDate: g.lastDate, ...priceStats(g.prices)! }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
