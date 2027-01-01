import "server-only";
import { addDays, monthEnd, monthOf, monthStart, todayISO, toDbDate, toISO } from "@/lib/dates";
import { toPaise } from "@/lib/money";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { listChores } from "@/server/services/chores";
import { countDeliveries, listDeliveries, listDeliveryDue } from "@/server/services/deliveries";
import { getElectricity } from "@/server/services/electricity";
import { grocerySpend, listNeeds } from "@/server/services/kitchen";

/** How the home itself is doing this month, for the first screen. */
export async function getHouse(ctx: Ctx, today = todayISO()) {
  const { householdId } = ctx;
  const month = monthOf(today);
  const [household, agreements, rentDue, rentPaid, electricity, powerBill, schedules, meals, deliveries, deliveryDue, chores, members, staff, deliveryCount, needs, groceries, shopped] = await Promise.all([
    db.household.findUniqueOrThrow({ where: { id: householdId }, select: { setupHiddenAt: true } }),
    db.rentRecord.count({ where: { householdId } }),
    db.billPayment.findFirst({ where: { householdId, type: "RENT", status: "PENDING" }, orderBy: { dueDate: "asc" }, select: { dueDate: true, amount: true } }),
    db.billPayment.findFirst({
      where: { householdId, type: "RENT", status: "PAID", dueDate: { gte: toDbDate(monthStart(month)), lte: toDbDate(monthEnd(month)) } },
      select: { paidDate: true },
    }),
    getElectricity(ctx, today),
    db.billPayment.findFirst({ where: { householdId, type: "ELECTRICITY", status: "PENDING", dueDate: { lte: toDbDate(addDays(today, 30)) } }, orderBy: { dueDate: "asc" }, select: { dueDate: true, amount: true, amountConfirmed: true } }),
    db.recurringBill.findMany({ where: { householdId }, select: { type: true } }),
    db.mealPlan.count({ where: { householdId } }),
    listDeliveries(ctx, month, today),
    listDeliveryDue(ctx, today),
    listChores(ctx, today),
    db.householdMember.count({ where: { householdId, active: true } }),
    db.householdStaff.count({ where: { householdId } }),
    countDeliveries(ctx),
    listNeeds(ctx),
    grocerySpend(ctx, month),
    db.shoppingListItem.count({ where: { list: { householdId } } }),
  ]);
  const setup = {
    rent: agreements > 0,
    electricity: Boolean(powerBill || electricity.last || electricity.lastNoted) || schedules.some((s) => s.type === "ELECTRICITY"),
    maid: staff > 0,
    meals: meals > 0,
    kitchen: shopped > 0 || groceries > 0,
    deliveries: deliveryCount > 0,
    bills: schedules.some((s) => s.type !== "RENT" && s.type !== "ELECTRICITY"),
    members: members > 1,
  };
  return {
    rent: agreements > 0 ? { next: rentDue && { dueDate: toISO(rentDue.dueDate), amount: toPaise(rentDue.amount) }, paidOn: toISO(rentPaid?.paidDate) } : null,
    electricity: {
      estimate: electricity.estimate,
      measured: electricity.measured,
      last: electricity.last,
      due: powerBill && { dueDate: toISO(powerBill.dueDate), amount: toPaise(powerBill.amount), estimated: !powerBill.amountConfirmed },
    },
    deliveries: deliveries.filter((d) => d.running),
    deliverySoFar: deliveries.reduce((sum, d) => sum + d.soFar.amount, 0),
    deliveryDue,
    chores,
    kitchen: { toBuy: needs.filter((n) => !n.checked).map((n) => n.name), spent: groceries },
    setup,
    setupHidden: Boolean(household.setupHiddenAt),
  };
}
export type House = Awaited<ReturnType<typeof getHouse>>;

/** Closes the setup list on the dashboard, or brings it back. */
export async function setSetupHidden(ctx: Ctx, hidden: boolean): Promise<void> {
  await db.household.update({ where: { id: ctx.householdId }, data: { setupHiddenAt: hidden ? new Date() : null } });
}
