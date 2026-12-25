import "server-only";
import type { MovementType } from "@/generated/prisma/enums";
import { todayISO } from "@/lib/dates";
import { formatQty, fromMilli, toMilli, type UnitCode } from "@/lib/units";
import type { Ctx } from "@/server/context";
import type { Tx } from "@/server/db";
import { DomainError, notFound } from "@/server/errors";
import { notify } from "@/server/services/notify";

export type LedgerEntry = {
  itemId: string;
  /** Signed change in thousandths of the item's own unit. */
  deltaMilli: number;
  type: MovementType;
  reason?: string;
  purchaseId?: string;
  mealPlanId?: string;
};

type LockedStock = { itemId: string; quantity: string; name: string; unit: UnitCode; minStock: string };

/**
 * The only code that changes stock. For each entry it writes an immutable
 * movement and the matching balance, holding a row lock so parallel updates queue up.
 */
export async function postMovements(
  tx: Tx,
  ctx: Ctx,
  entries: LedgerEntry[],
  options: { allowNegative?: boolean } = {},
): Promise<Map<string, number>> {
  const changes = entries.filter((e) => e.deltaMilli !== 0);
  const itemIds = [...new Set(changes.map((e) => e.itemId))];
  const balances = new Map<string, number>();
  if (itemIds.length === 0) return balances;

  // Locking in ID order keeps two multi-item operations from deadlocking.
  const locked = await tx.$queryRaw<LockedStock[]>`
    SELECT s."itemId", s."quantity"::text, i."name", i."unit"::text, i."minStock"::text
    FROM "InventoryStock" s JOIN "InventoryItem" i ON i."id" = s."itemId"
    WHERE s."householdId" = ${ctx.householdId}::uuid AND s."itemId" = ANY(${itemIds}::uuid[])
    ORDER BY s."itemId" FOR UPDATE OF s`;
  if (locked.length !== itemIds.length) throw notFound("An inventory item");

  const stock = new Map(locked.map((row) => [row.itemId, row]));
  for (const row of locked) balances.set(row.itemId, toMilli(row.quantity));

  for (const entry of changes) {
    const item = stock.get(entry.itemId)!;
    const before = balances.get(entry.itemId)!;
    const after = before + entry.deltaMilli;
    const goesNegative = entry.deltaMilli < 0 && after < 0;
    if (goesNegative && !options.allowNegative) {
      throw new DomainError(
        "NEGATIVE_STOCK",
        `Only ${formatQty(Math.max(before, 0), item.unit)} of ${item.name} is recorded in stock, and this needs ${formatQty(-entry.deltaMilli, item.unit)}.`,
      );
    }
    balances.set(entry.itemId, after);
    await tx.inventoryMovement.create({
      data: {
        householdId: ctx.householdId,
        itemId: entry.itemId,
        type: entry.type,
        quantityDelta: fromMilli(entry.deltaMilli),
        balanceAfter: fromMilli(after),
        negativeAuthorized: goesNegative,
        reason: entry.reason,
        purchaseId: entry.purchaseId,
        mealPlanId: entry.mealPlanId,
        createdById: ctx.memberId,
      },
    });
  }

  for (const [itemId, balance] of balances) {
    const item = stock.get(itemId)!;
    await tx.inventoryStock.update({ where: { itemId }, data: { quantity: fromMilli(balance) } });
    await alertIfLow(tx, ctx, item, toMilli(item.quantity), balance);
  }
  return balances;
}

/** Notifies when an item crosses its threshold, not on every change below it. */
async function alertIfLow(tx: Tx, ctx: Ctx, item: LockedStock, before: number, after: number) {
  const min = toMilli(item.minStock);
  const ranOut = before > 0 && after <= 0;
  const ranLow = min > 0 && before > min && after <= min;
  if (!ranOut && !ranLow) return;
  await notify(tx, ctx.householdId, {
    type: "LOW_STOCK",
    title: after <= 0 ? `${item.name} is out of stock` : `${item.name} is running low`,
    body: after <= 0 ? "Add it to the shopping list." : `${formatQty(after, item.unit)} left.`,
    href: `/inventory/${item.itemId}`,
    dedupeKey: `stock:${item.itemId}:${after <= 0 ? "out" : "low"}:${todayISO()}`,
  });
}
