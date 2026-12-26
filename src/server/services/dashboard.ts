import "server-only";
import { addDays, monthEnd, monthOf, monthStart, shiftMonth, todayISO, toDbDate, toISO } from "@/lib/dates";
import { toPaise } from "@/lib/money";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { listBills } from "@/server/services/bills";
import { getBudgetStatus } from "@/server/services/budgets";
import { listItems } from "@/server/services/inventory";
import { listTasks } from "@/server/services/maintenance";
import { getRequirements, listMeals } from "@/server/services/meals";
import { listActivity } from "@/server/services/notifications";
import { listPurchases } from "@/server/services/purchases";
import { getBalances } from "@/server/services/settlements";
import { listSalaryDue } from "@/server/services/staff";

/** Everything on the landing page, read live from the database. */
export async function getDashboard(ctx: Ctx) {
  const today = todayISO();
  const month = monthOf(today);
  const { householdId } = ctx;
  const monthDates = (m: string) => ({ gte: toDbDate(monthStart(m)), lte: toDbDate(monthEnd(m)) });
  const shared = { householdId, voidedAt: null, scope: "SHARED" as const };

  const [byMember, lastMonth, balances, budget, bills, items, purchases, staff, salaries, meals, missing, tasks, activity, categories] =
    await Promise.all([
      db.expense.groupBy({ by: ["paidById"], where: { ...shared, expenseDate: monthDates(month) }, _sum: { amount: true } }),
      db.expense.aggregate({
        // The same number of days last month, so the comparison is fair mid-month.
        where: {
          ...shared,
          expenseDate: { gte: toDbDate(monthStart(shiftMonth(month, -1))), lte: toDbDate(sameDayLastMonth(today)) },
        },
        _sum: { amount: true },
      }),
      getBalances(ctx),
      getBudgetStatus(ctx, month),
      listBills(ctx, { status: "PENDING", dueBy: addDays(today, 30), take: 20 }, today),
      listItems(ctx),
      listPurchases(ctx, { take: 4 }),
      db.householdStaff.findMany({
        where: { householdId, active: true },
        include: { attendance: { where: { date: toDbDate(today) } } },
        orderBy: { joiningDate: "asc" },
      }),
      listSalaryDue(ctx, today),
      listMeals(ctx, today, today),
      getRequirements(ctx, today, today),
      listTasks(ctx, { open: true }, today),
      listActivity(ctx, { take: 8 }),
      db.expense.groupBy({ by: ["categoryId"], where: { ...shared, expenseDate: monthDates(month) }, _sum: { amount: true } }),
    ]);

  const paid = new Map(byMember.map((r) => [r.paidById, toPaise(r._sum.amount)]));
  const lines = new Map(budget.categories.map((c) => [c.categoryId, c]));
  return {
    today,
    month,
    spent: [...paid.values()].reduce((a, b) => a + b, 0),
    lastMonthToDate: toPaise(lastMonth._sum.amount),
    members: balances.members.map((m) => ({ id: m.memberId, name: m.name, paid: paid.get(m.memberId) ?? 0 })),
    transfers: balances.transfers,
    budget: budget.overall,
    categories: categories
      .map((c) => ({ key: lines.get(c.categoryId)?.key ?? null, name: lines.get(c.categoryId)?.name ?? "Other", amount: toPaise(c._sum.amount) }))
      .sort((a, b) => b.amount - a.amount),
    bills,
    inventory: {
      total: items.length,
      low: items.filter((i) => i.status === "LOW"),
      out: items.filter((i) => i.status === "OUT"),
      expiring: items.filter((i) => i.expiring),
    },
    purchases,
    staff: staff.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.attendance[0]?.status ?? null,
      joined: toISO(s.joiningDate) <= today,
    })),
    salaries,
    meals,
    missing: missing.filter((m) => m.missingMilli > 0),
    tasks,
    activity,
  };
}
export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;

function sameDayLastMonth(today: string): string {
  const previous = shiftMonth(monthOf(today), -1);
  const candidate = `${previous}-${today.slice(8)}`;
  const last = monthEnd(previous);
  return candidate > last || today === monthEnd(monthOf(today)) ? last : candidate;
}
