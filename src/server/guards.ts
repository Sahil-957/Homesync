import "server-only";
import type { Ctx } from "@/server/context";
import type { Tx } from "@/server/db";
import { DomainError, notFound } from "@/server/errors";

/**
 * Ownership checks for IDs that arrive from the client. A foreign key proves a
 * row exists; these prove it belongs to the caller's household.
 */
export async function assertMembers(tx: Tx, ctx: Ctx, ids: (string | null | undefined)[]): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return;
  const count = await tx.householdMember.count({ where: { householdId: ctx.householdId, id: { in: unique } } });
  if (count !== unique.length) throw notFound("That household member");
}

export async function assertCategory(tx: Tx, ctx: Ctx, id: string, kind: "EXPENSE" | "INVENTORY"): Promise<void> {
  const found = await tx.category.count({ where: { id, kind, householdId: ctx.householdId } });
  if (!found) throw notFound("That category");
}

export async function systemCategoryId(tx: Tx, ctx: Ctx, kind: "EXPENSE" | "INVENTORY", key: string): Promise<string> {
  const category = await tx.category.findFirst({
    where: { householdId: ctx.householdId, kind, systemKey: { in: [key, "OTHER"] } },
    orderBy: { sortOrder: "asc" },
    select: { id: true },
  });
  if (!category) throw new DomainError("SETUP", "This household has no expense categories. Add one in Settings.");
  return category.id;
}

/** For things already paid. Also catches a year typed as 0026. */
export function assertPastDay(date: string, today: string): void {
  if (date > today) throw new DomainError("FUTURE_DATE", "Choose today or an earlier day.", "date");
  if (date < "2000-01-01") throw new DomainError("OLD_DATE", "Check the year.", "date");
}

export async function memberName(tx: Tx, id: string): Promise<string> {
  const member = await tx.householdMember.findUnique({ where: { id }, select: { displayName: true } });
  return member?.displayName ?? "A member";
}
