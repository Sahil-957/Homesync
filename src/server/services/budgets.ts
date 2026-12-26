import "server-only";
import { z } from "zod";
import { formatMonth, monthEnd, monthStart, toDbDate } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { zMoney, zMonth, zOptId } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction } from "@/server/db";
import { assertCategory } from "@/server/guards";

export const budgetSchema = z.object({ month: zMonth, categoryId: zOptId, amount: zMoney });

/** Sets a budget from this month onwards. Zero removes it. Earlier months keep their budget. */
export async function setBudget(ctx: Ctx, input: z.output<typeof budgetSchema>): Promise<void> {
  await transaction(async (tx) => {
    const categoryId = input.categoryId ?? null;
    if (categoryId) await assertCategory(tx, ctx, categoryId, "EXPENSE");
    const month = toDbDate(monthStart(input.month));
    const amount = fromPaise(input.amount);
    const existing = await tx.budget.findFirst({ where: { householdId: ctx.householdId, categoryId, month } });
    if (existing) await tx.budget.update({ where: { id: existing.id }, data: { amount } });
    else await tx.budget.create({ data: { householdId: ctx.householdId, categoryId, month, amount } });
    await audit(tx, ctx, {
      action: "budget.updated",
      entityType: "Budget",
      summary: input.amount
        ? `Set a budget of ${formatPaise(input.amount)} from ${formatMonth(input.month)}`
        : `Removed a budget from ${formatMonth(input.month)}`,
    });
  });
}

export type BudgetLine = { categoryId: string | null; key: string | null; name: string; budget: number; spent: number };

/** Budget against actual shared spending for one month. */
export async function getBudgetStatus(ctx: Ctx, month: string): Promise<{ overall: BudgetLine; categories: BudgetLine[] }> {
  const { householdId } = ctx;
  const [budgets, spending, categories] = await Promise.all([
    db.budget.findMany({
      where: { householdId, month: { lte: toDbDate(monthStart(month)) } },
      orderBy: { month: "desc" },
    }),
    db.expense.groupBy({
      by: ["categoryId"],
      where: {
        householdId,
        voidedAt: null,
        scope: "SHARED",
        expenseDate: { gte: toDbDate(monthStart(month)), lte: toDbDate(monthEnd(month)) },
      },
      _sum: { amount: true },
    }),
    db.category.findMany({
      where: { householdId, kind: "EXPENSE" },
      select: { id: true, name: true, systemKey: true, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);

  const effective = new Map<string | null, number>();
  for (const b of budgets) if (!effective.has(b.categoryId)) effective.set(b.categoryId, toPaise(b.amount));
  const spent = new Map(spending.map((s) => [s.categoryId, toPaise(s._sum.amount)]));

  return {
    overall: {
      categoryId: null,
      key: null,
      name: "Whole household",
      budget: effective.get(null) ?? 0,
      spent: [...spent.values()].reduce((a, b) => a + b, 0),
    },
    categories: categories
      .map((c) => ({
        categoryId: c.id,
        key: c.systemKey,
        name: c.name,
        budget: effective.get(c.id) ?? 0,
        spent: spent.get(c.id) ?? 0,
        active: c.active,
      }))
      .filter((c) => c.active || c.spent > 0 || c.budget > 0),
  };
}
