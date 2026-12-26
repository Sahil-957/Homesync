import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { MOVEMENT_TYPES } from "@/lib/constants";
import { addDays, todayISO, toDbDate, toISO } from "@/lib/dates";
import { fromPaise, toPaise } from "@/lib/money";
import { formatQty, fromMilli, toMilli, type UnitCode } from "@/lib/units";
import { zBool, zDate, zId, zMoney, zOptId, zOptText, zQtyOrZero, zText, zUnit } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { DomainError, isUniqueViolation, notFound } from "@/server/errors";
import { assertCategory } from "@/server/guards";
import { postMovements } from "@/server/services/ledger";

export const itemSchema = z.object({
  name: zText("an item name", 80),
  categoryId: zId,
  unit: zUnit,
  description: zOptText(300),
  minStock: zQtyOrZero.optional(),
  reorderQuantity: zQtyOrZero.optional(),
  preferredBrand: zOptText(60),
  locationId: zOptId,
  lastPrice: zMoney.optional(),
  expiryDate: zDate.optional(),
  /** Only read when the item is created. Later changes go through the ledger. */
  openingStock: zQtyOrZero.optional(),
});
export type ItemInput = z.output<typeof itemSchema>;

const itemData = (input: ItemInput) => ({
  name: input.name,
  categoryId: input.categoryId,
  unit: input.unit,
  description: input.description ?? null,
  minStock: fromMilli(input.minStock ?? 0),
  reorderQuantity: input.reorderQuantity ? fromMilli(input.reorderQuantity) : null,
  preferredBrand: input.preferredBrand ?? null,
  locationId: input.locationId ?? null,
  lastPrice: input.lastPrice !== undefined ? fromPaise(input.lastPrice) : null,
  expiryDate: input.expiryDate ? toDbDate(input.expiryDate) : null,
});

async function assertItemRefs(tx: Tx, ctx: Ctx, input: ItemInput) {
  await assertCategory(tx, ctx, input.categoryId, "INVENTORY");
  if (input.locationId) {
    const found = await tx.inventoryLocation.count({ where: { id: input.locationId, householdId: ctx.householdId } });
    if (!found) throw notFound("That storage location");
  }
}

/** Creates an item with a zero balance, then posts any opening stock to the ledger. */
export async function insertItem(tx: Tx, ctx: Ctx, input: ItemInput): Promise<string> {
  await assertItemRefs(tx, ctx, input);
  const twin = await tx.inventoryItem.findFirst({
    where: { householdId: ctx.householdId, name: { equals: input.name, mode: "insensitive" } },
    select: { active: true },
  });
  if (twin) {
    throw new DomainError(
      "DUPLICATE",
      twin.active ? `“${input.name}” is already in your inventory.` : `“${input.name}” exists but is inactive. Reactivate it instead.`,
      "name",
    );
  }
  const item = await tx.inventoryItem.create({
    data: {
      householdId: ctx.householdId,
      ...itemData(input),
      stock: { create: { householdId: ctx.householdId } },
    },
    select: { id: true },
  });
  if (input.openingStock) {
    await postMovements(tx, ctx, [{ itemId: item.id, deltaMilli: input.openingStock, type: "OPENING" }]);
  }
  return item.id;
}

export async function createItem(ctx: Ctx, input: ItemInput): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const id = await insertItem(tx, ctx, input);
    await audit(tx, ctx, {
      action: "item.created",
      entityType: "InventoryItem",
      entityId: id,
      summary: `Added “${input.name}” to the inventory`,
    });
    return { id };
  });
}

export async function updateItem(ctx: Ctx, id: string, input: ItemInput): Promise<void> {
  try {
    await transaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: { id, householdId: ctx.householdId },
        include: { _count: { select: { movements: true, mealIngredients: true } } },
      });
      if (!item) throw notFound("That item");
      if (item.unit !== input.unit && item._count.movements + item._count.mealIngredients > 0) {
        throw new DomainError("UNIT_LOCKED", "The unit cannot change once an item has history. Create a new item instead.", "unit");
      }
      await assertItemRefs(tx, ctx, input);
      await tx.inventoryItem.update({ where: { id }, data: itemData(input) });
      await audit(tx, ctx, {
        action: "item.updated",
        entityType: "InventoryItem",
        entityId: id,
        summary: `Edited “${input.name}”`,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError("DUPLICATE", `“${input.name}” is already in your inventory.`, "name");
    throw error;
  }
}

export async function setItemActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await transaction(async (tx) => {
    const item = await tx.inventoryItem.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!item) throw notFound("That item");
    await tx.inventoryItem.update({ where: { id }, data: { active } });
    await audit(tx, ctx, {
      action: active ? "item.activated" : "item.deactivated",
      entityType: "InventoryItem",
      entityId: id,
      summary: `${active ? "Reactivated" : "Deactivated"} “${item.name}”`,
    });
  });
}

export const stockChangeSchema = z
  .object({
    itemId: zId,
    kind: z.enum(["ADDITION", "CONSUMPTION", "WASTAGE", "RETURN", "ADJUSTMENT"]),
    /** For ADJUSTMENT this is the counted stock. Otherwise it is the amount moved. */
    quantity: zQtyOrZero,
    reason: zOptText(200),
    allowNegative: zBool,
  })
  .refine((v) => v.kind === "ADJUSTMENT" || v.quantity > 0, { path: ["quantity"], message: "Enter a quantity greater than zero." });

export async function changeStock(ctx: Ctx, input: z.output<typeof stockChangeSchema>): Promise<{ balance: number }> {
  return transaction(async (tx) => {
    // Lock first so a counted quantity is compared with the settled balance.
    await tx.$queryRaw`SELECT "itemId" FROM "InventoryStock" WHERE "itemId" = ${input.itemId}::uuid AND "householdId" = ${ctx.householdId}::uuid FOR UPDATE`;
    const item = await tx.inventoryItem.findFirst({
      where: { id: input.itemId, householdId: ctx.householdId },
      include: { stock: true },
    });
    if (!item?.stock) throw notFound("That item");
    const current = toMilli(item.stock.quantity);
    const delta =
      input.kind === "ADJUSTMENT" ? input.quantity - current : input.kind === "ADDITION" ? input.quantity : -input.quantity;
    if (delta === 0) return { balance: current };
    const balances = await postMovements(
      tx,
      ctx,
      [{ itemId: item.id, deltaMilli: delta, type: input.kind, reason: input.reason }],
      { allowNegative: input.allowNegative },
    );
    const balance = balances.get(item.id)!;
    const sign = delta > 0 ? "+" : "−";
    await audit(tx, ctx, {
      action: "stock.changed",
      entityType: "InventoryItem",
      entityId: item.id,
      summary: `${item.name}: ${MOVEMENT_TYPES[input.kind].toLowerCase()} ${sign}${formatQty(Math.abs(delta), item.unit)}, now ${formatQty(balance, item.unit)}`,
    });
    return { balance };
  });
}

// ── Reads ──

export type StockStatus = "OUT" | "LOW" | "OK";

export function stockStatus(stockMilli: number, minMilli: number): StockStatus {
  if (stockMilli <= 0) return "OUT";
  return minMilli > 0 && stockMilli <= minMilli ? "LOW" : "OK";
}

/** The set reorder quantity, or enough to reach twice the minimum. */
export function suggestReorder(stockMilli: number, minMilli: number, reorderMilli: number | null): number {
  if (reorderMilli) return reorderMilli;
  return minMilli > 0 ? Math.max(minMilli, minMilli * 2 - Math.max(0, stockMilli)) : 1000;
}

const itemInclude = {
  category: { select: { id: true, name: true, systemKey: true, isSupply: true } },
  location: { select: { id: true, name: true } },
  stock: true,
} satisfies Prisma.InventoryItemInclude;

function toItemDTO(row: Prisma.InventoryItemGetPayload<{ include: typeof itemInclude }>, expiryLimit: string) {
  const stock = toMilli(row.stock?.quantity);
  const min = toMilli(row.minStock);
  const expiryDate = toISO(row.expiryDate);
  const reorder = row.reorderQuantity ? toMilli(row.reorderQuantity) : null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    location: row.location,
    unit: row.unit as UnitCode,
    stock,
    min,
    reorder,
    suggested: suggestReorder(stock, min, reorder),
    status: stockStatus(stock, min),
    brand: row.preferredBrand,
    lastPrice: row.lastPrice ? toPaise(row.lastPrice) : null,
    lastPurchaseDate: toISO(row.lastPurchaseDate),
    expiryDate,
    expiring: Boolean(expiryDate && stock > 0 && expiryDate <= expiryLimit),
    active: row.active,
    updatedAt: (row.stock?.updatedAt ?? row.updatedAt).toISOString(),
  };
}
export type ItemDTO = ReturnType<typeof toItemDTO>;

async function expiryLimit(ctx: Ctx) {
  const household = await db.household.findUniqueOrThrow({
    where: { id: ctx.householdId },
    select: { expiryAlertDays: true },
  });
  return addDays(todayISO(), household.expiryAlertDays);
}

export async function listItems(ctx: Ctx, options: { inactive?: boolean } = {}): Promise<ItemDTO[]> {
  const [rows, limit] = await Promise.all([
    db.inventoryItem.findMany({
      where: { householdId: ctx.householdId, active: !options.inactive },
      include: itemInclude,
      orderBy: { name: "asc" },
    }),
    expiryLimit(ctx),
  ]);
  return rows.map((row) => toItemDTO(row, limit));
}

export async function getItem(ctx: Ctx, id: string): Promise<ItemDTO | null> {
  const [row, limit] = await Promise.all([
    db.inventoryItem.findFirst({ where: { id, householdId: ctx.householdId }, include: itemInclude }),
    expiryLimit(ctx),
  ]);
  return row ? toItemDTO(row, limit) : null;
}

export async function listMovements(ctx: Ctx, filters: { itemId?: string; take?: number } = {}) {
  const rows = await db.inventoryMovement.findMany({
    where: { householdId: ctx.householdId, itemId: filters.itemId },
    include: { item: { select: { name: true, unit: true } }, createdBy: { select: { displayName: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: filters.take ?? 50,
  });
  return rows.map((m) => ({
    id: m.id,
    itemId: m.itemId,
    itemName: m.item.name,
    unit: m.item.unit as UnitCode,
    type: m.type,
    delta: toMilli(m.quantityDelta),
    balance: toMilli(m.balanceAfter),
    reason: m.reason,
    purchaseId: m.purchaseId,
    by: m.createdBy?.displayName ?? null,
    at: m.createdAt.toISOString(),
  }));
}
export type MovementDTO = Awaited<ReturnType<typeof listMovements>>[number];

