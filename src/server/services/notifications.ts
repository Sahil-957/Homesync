import "server-only";
import { addDays, diffDays, formatDate, formatMonth, monthOf, relativeDay, startOfWeek, todayISO, toDbDate, toISO } from "@/lib/dates";
import { formatPaise, toPaise } from "@/lib/money";
import type { Ctx } from "@/server/context";
import { db, transaction } from "@/server/db";
import { generateBills } from "@/server/services/bills";
import { getBudgetStatus } from "@/server/services/budgets";
import { listChores } from "@/server/services/chores";
import { listDeliveryDue } from "@/server/services/deliveries";
import { getElectricity } from "@/server/services/electricity";
import { listItems } from "@/server/services/inventory";
import { notify, type NotificationInput } from "@/server/services/notify";
import { listSalaryDue } from "@/server/services/staff";

/**
 * Daily housekeeping for one household: creates upcoming bills and raises reminders.
 * Everything is idempotent, so running it twice, or in parallel, changes nothing.
 */
export async function runAutomation(householdId: string, today = todayISO()): Promise<{ bills: number; reminders: number }> {
  const bills = await transaction((tx) => generateBills(tx, householdId, today));
  const reminders = await collectReminders(householdId, today);
  for (const reminder of reminders) await notify(db, householdId, reminder);
  await db.household.update({ where: { id: householdId }, data: { automationRanOn: toDbDate(today) } });
  return { bills, reminders: reminders.length };
}

/** Runs the job on the first visit of the day, so reminders work even without a scheduler. */
export async function ensureAutomation(householdId: string): Promise<void> {
  const today = todayISO();
  const household = await db.household.findUnique({ where: { id: householdId }, select: { automationRanOn: true } });
  if (!household || toISO(household.automationRanOn) === today) return;
  try {
    await runAutomation(householdId, today);
  } catch (error) {
    // Reminders must never stop someone opening the app. The next visit retries.
    console.error("Daily automation failed", error);
  }
}

async function collectReminders(householdId: string, today: string): Promise<NotificationInput[]> {
  const settings = await db.household.findUniqueOrThrow({ where: { id: householdId } });
  // Read-only system context: these queries only use the household ID.
  const ctx: Ctx = { householdId, memberId: "", role: "MEMBER" };
  const week = startOfWeek(today);
  const list: NotificationInput[] = [];

  const [bills, items, salaries, assets, tasks, budget, chores, deliveries, rents, electricity] = await Promise.all([
    db.billPayment.findMany({
      where: { householdId, status: "PENDING", dueDate: { lte: toDbDate(addDays(today, settings.billReminderDays)) } },
      orderBy: { dueDate: "asc" },
    }),
    listItems(ctx),
    listSalaryDue(ctx, today),
    db.asset.findMany({
      where: {
        householdId,
        active: true,
        warrantyExpiry: { gte: toDbDate(today), lte: toDbDate(addDays(today, settings.warrantyAlertDays)) },
      },
    }),
    db.maintenanceTask.findMany({
      where: { householdId, status: { in: ["PENDING", "IN_PROGRESS"] }, expectedDate: { lte: toDbDate(addDays(today, 1)) } },
    }),
    getBudgetStatus(ctx, monthOf(today)),
    listChores(ctx, today),
    listDeliveryDue(ctx, today),
    db.rentRecord.findMany({ where: { householdId, active: true, endDate: { gte: toDbDate(today), lte: toDbDate(addDays(today, 60)) } } }),
    getElectricity(ctx, today),
  ]);

  for (const bill of bills) {
    const due = toISO(bill.dueDate);
    const amount = formatPaise(toPaise(bill.amount));
    if (due < today) {
      list.push({
        type: "BILL_OVERDUE",
        title: `${bill.title} is overdue`,
        body: `${amount} was due on ${formatDate(due)}.`,
        href: "/bills",
        // Reminds weekly until it is paid.
        dedupeKey: `bill-overdue:${bill.id}:${Math.floor((diffDays(due, today) - 1) / 7)}`,
      });
    } else {
      list.push({
        type: "BILL_UPCOMING",
        title: `${bill.title} is due ${relativeDay(due, today)}`,
        body: `${amount}, due ${formatDate(due)}.`,
        href: "/bills",
        dedupeKey: `bill-upcoming:${bill.id}:${due}`,
      });
    }
  }

  const low = items.filter((i) => i.status !== "OK" && i.min > 0);
  if (low.length) {
    list.push({
      type: "LOW_STOCK",
      title: `${low.length} ${low.length === 1 ? "item needs" : "items need"} restocking`,
      body: low.slice(0, 4).map((i) => i.name).join(", ") + (low.length > 4 ? ` and ${low.length - 4} more` : ""),
      href: "/inventory?status=low",
      dedupeKey: `low-stock:${week}`,
    });
  }

  for (const item of items.filter((i) => i.expiring)) {
    list.push({
      type: "EXPIRING",
      title: item.expiryDate! < today ? `${item.name} has expired` : `${item.name} expires ${relativeDay(item.expiryDate!, today)}`,
      body: `Best before ${formatDate(item.expiryDate)}.`,
      href: `/inventory/${item.id}`,
      dedupeKey: `expiry:${item.id}:${item.expiryDate}:${item.expiryDate! < today ? "expired" : "soon"}`,
    });
  }

  for (const s of salaries.filter((s) => s.dueDate <= addDays(today, settings.billReminderDays))) {
    list.push({
      type: "SALARY_DUE",
      title: `${s.name}’s salary is ${s.dueDate < today ? "overdue" : `due ${relativeDay(s.dueDate, today)}`}`,
      body: `${formatPaise(s.outstanding)} for ${formatMonth(s.month)}.`,
      href: `/maid?staff=${s.staffId}&month=${s.month}`,
      dedupeKey: `salary:${s.staffId}:${s.month}:${s.dueDate < today ? `late:${week}` : "due"}`,
    });
  }

  for (const asset of assets) {
    const expiry = toISO(asset.warrantyExpiry)!;
    list.push({
      type: "WARRANTY_EXPIRY",
      title: `${asset.name} warranty ends ${relativeDay(expiry, today)}`,
      body: `Covered until ${formatDate(expiry)}.`,
      href: "/maintenance?view=appliances",
      dedupeKey: `warranty:${asset.id}:${expiry}`,
    });
  }

  for (const task of tasks) {
    const due = toISO(task.expectedDate)!;
    list.push({
      type: "MAINTENANCE_DUE",
      title: due < today ? `“${task.title}” is past its date` : `“${task.title}” is due ${relativeDay(due, today)}`,
      body: `Expected by ${formatDate(due)}.`,
      href: "/maintenance",
      dedupeKey: `task:${task.id}:${due < today ? `late:${week}` : due}`,
    });
  }

  for (const chore of chores.filter((c) => c.due)) {
    list.push({
      type: "GENERAL",
      title: chore.nextDue < today ? `“${chore.title}” is still to be done` : `“${chore.title}” is due today`,
      body: chore.assignedTo ? `It is ${chore.assignedTo.name}’s turn.` : "Whoever is free can do it.",
      href: "/chores",
      dedupeKey: `chore:${chore.id}:${chore.nextDue}${chore.nextDue < today ? `:late:${week}` : ""}`,
      onlyMemberId: chore.assignedTo?.id,
    });
  }

  for (const d of deliveries) {
    list.push({
      type: "GENERAL",
      title: `${d.name} for ${formatMonth(d.month)} is not paid yet`,
      body: `${formatPaise(d.left)} to pay.`,
      href: `/deliveries?month=${d.month}`,
      dedupeKey: `delivery:${d.id}:${d.month}:${d.dueDate < today ? `late:${week}` : "due"}`,
    });
  }

  for (const rent of rents) {
    const end = toISO(rent.endDate)!;
    const days = diffDays(today, end);
    list.push({
      type: "GENERAL",
      title: `Your rent agreement ends ${relativeDay(end, today)}`,
      body: `${rent.propertyName}, until ${formatDate(end)}. Renew it or plan the move.`,
      href: "/rent",
      dedupeKey: `rent-end:${rent.id}:${end}:${days <= 7 ? 7 : days <= 30 ? 30 : 60}`,
    });
  }

  // Only for homes that note the meter. Others are left alone.
  const noted = electricity.lastNoted;
  if (noted && diffDays(noted.date, today) >= 7) {
    list.push({
      type: "GENERAL",
      title: "Note the electricity meter",
      body: `Last noted on ${formatDate(noted.date)}. A reading every week keeps the estimate close.`,
      href: "/electricity?open=reading",
      dedupeKey: `meter:${week}`,
    });
  }
  const { estimate, last, measured } = electricity;
  if (measured && last && estimate?.projectedUnits && estimate.days >= 7 && estimate.projectedUnits > last.units * 1.25) {
    list.push({
      type: "GENERAL",
      title: "Electricity use is higher than last time",
      body: `Heading for ${Math.round(estimate.projectedUnits / 100)} units${estimate.projectedAmount ? ` and about ${formatPaise(Math.round(estimate.projectedAmount / 100) * 100)}` : ""}. The last bill was ${Math.round(last.units / 100)} units.`,
      href: "/electricity",
      dedupeKey: `electricity-high:${estimate.since}`,
    });
  }

  const { overall } = budget;
  if (overall.budget > 0) {
    const used = Math.round((overall.spent / overall.budget) * 100);
    const level = used >= 100 ? 100 : used >= 85 ? 85 : 0;
    if (level) {
      list.push({
        type: "BUDGET",
        title: level === 100 ? "This month’s budget is used up" : `${used}% of this month’s budget is used`,
        body: `${formatPaise(overall.spent)} spent of ${formatPaise(overall.budget)}.`,
        href: "/budgets",
        dedupeKey: `budget:${monthOf(today)}:${level}`,
      });
    }
  }
  return list;
}

// ── Reads and updates for the signed-in member ──

export async function listNotifications(ctx: Ctx, take = 50) {
  const rows = await db.notification.findMany({
    where: { householdId: ctx.householdId, memberId: ctx.memberId },
    orderBy: { createdAt: "desc" },
    take,
  });
  return rows.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    href: n.href,
    read: Boolean(n.readAt),
    at: n.createdAt.toISOString(),
  }));
}
export type NotificationDTO = Awaited<ReturnType<typeof listNotifications>>[number];

export const countUnread = (ctx: Ctx) =>
  db.notification.count({ where: { householdId: ctx.householdId, memberId: ctx.memberId, readAt: null } });

export async function markRead(ctx: Ctx, id?: string): Promise<void> {
  await db.notification.updateMany({
    where: { householdId: ctx.householdId, memberId: ctx.memberId, readAt: null, id },
    data: { readAt: new Date() },
  });
}

export async function listActivity(ctx: Ctx, options: { take?: number; before?: Date } = {}) {
  const rows = await db.activityLog.findMany({
    where: { householdId: ctx.householdId, ...(options.before && { createdAt: { lt: options.before } }) },
    include: { member: { select: { displayName: true } } },
    orderBy: { createdAt: "desc" },
    take: options.take ?? 50,
  });
  return rows.map((a) => ({
    id: a.id,
    summary: a.summary,
    entityType: a.entityType,
    by: a.member?.displayName ?? "HomeSync",
    at: a.createdAt.toISOString(),
  }));
}
export type ActivityDTO = Awaited<ReturnType<typeof listActivity>>[number];
