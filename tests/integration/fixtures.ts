import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { monthOf, todayISO } from "@/lib/dates";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { expenseSchema, type ExpenseInput } from "@/server/services/expenses";
import { acceptInvite, createHousehold } from "@/server/services/households";
import { createItem, itemSchema } from "@/server/services/inventory";
import { createInvite } from "@/server/services/invites";
import { purchaseSchema, type PurchaseInput } from "@/server/services/purchases";

export const today = todayISO();
export const thisMonth = monthOf(today);

const newUser = (name: string) => db.user.create({ data: { name, email: `${randomUUID()}@example.test` } });

export type World = { a: Ctx; b: Ctx; category: (key: string, kind?: "EXPENSE" | "INVENTORY") => Promise<string> };

/** A fresh two-person household. Each test builds its own, so files can run in parallel. */
export async function createWorld(): Promise<World> {
  const a = await createHousehold((await newUser("Asha")).id, { name: "Test home", displayName: "Asha", address: undefined });
  const { token } = await createInvite(a);
  const b = await acceptInvite((await newUser("Bala")).id, token, "Bala");
  return {
    a,
    b,
    category: async (key, kind = "EXPENSE") =>
      (await db.category.findFirstOrThrow({ where: { householdId: a.householdId, kind, systemKey: key } })).id,
  };
}

export const equal = (...ids: string[]) => ({ scope: "SHARED", type: "EQUAL", shares: ids.map((memberId) => ({ memberId, value: "" })) }) as const;

/** Parses like the real form does, so tests cover validation too. */
export async function expense(world: World, overrides: Partial<z.input<typeof expenseSchema>> = {}): Promise<ExpenseInput> {
  return expenseSchema.parse({
    title: "Groceries",
    amount: "2000",
    categoryId: await world.category("GROCERIES"),
    date: today,
    paidById: world.a.memberId,
    paymentMethod: "UPI",
    split: equal(world.a.memberId, world.b.memberId),
    ...overrides,
  });
}

export async function item(world: World, name: string, unit = "KG", extra: Record<string, unknown> = {}, category = "GRAINS"): Promise<string> {
  const input = itemSchema.parse({ name, unit, categoryId: await world.category(category, "INVENTORY"), ...extra });
  return (await createItem(world.a, input)).id;
}

export function purchase(world: World, lines: Record<string, unknown>[], overrides: Partial<z.input<typeof purchaseSchema>> = {}): PurchaseInput {
  return purchaseSchema.parse({
    storeName: "Corner Store",
    date: today,
    purchasedById: world.a.memberId,
    paymentMethod: "UPI",
    split: equal(world.a.memberId, world.b.memberId),
    lines,
    ...overrides,
  });
}

export const stockOf = async (itemId: string) => Number((await db.inventoryStock.findUniqueOrThrow({ where: { itemId } })).quantity);

/** The ledger must always explain the balance. */
export async function ledgerMatches(itemId: string): Promise<boolean> {
  const sum = await db.inventoryMovement.aggregate({ where: { itemId }, _sum: { quantityDelta: true } });
  return Number(sum._sum.quantityDelta ?? 0) === (await stockOf(itemId));
}

export const outcomes = async (work: Promise<unknown>[]) => {
  const results = await Promise.allSettled(work);
  return {
    ok: results.filter((r) => r.status === "fulfilled").length,
    codes: results.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code?: string }).code ?? String(r.reason)] : [])),
  };
};
