import "server-only";
import { z } from "zod";
import type { HouseholdStaff } from "@/generated/prisma/client";
import { VISIT_KEYS, type AttendanceStatus, type DayMarks, type Visit } from "@/lib/attendance";
import { ATTENDANCE, PER_DAY_BASIS, VISITS } from "@/lib/constants";
import { formatDate, formatMonth, isoWeekday, monthEnd, monthOf, monthStart, shiftMonth, todayISO, toDbDate, toISO, daysInMonth } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { zAmount, zBool, zDate, zEnum, zId, zIdempotencyKey, zInt, zJson, zMonth, zOptText, zSignedMoney, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { computeSalary, type SalaryBreakdown } from "@/server/domain/salary";
import { DomainError, notFound } from "@/server/errors";
import { assertMembers, systemCategoryId } from "@/server/guards";
import { idempotent, insertExpense, voidLinkedExpense, zPaymentMethod, zSplit } from "@/server/services/expenses";

export const staffSchema = z
  .object({
    name: zText("a name", 80),
    phone: zOptText(20),
    monthlySalary: zAmount,
    joiningDate: zDate,
    leavingDate: zDate.optional(),
    salaryDueDay: zInt(1, 28),
    deductionMode: z.enum(["NONE", "PER_DAY"]),
    perDayBasis: zEnum(PER_DAY_BASIS).default("CALENDAR_DAYS"),
    paidLeavesAllowed: zInt(0, 31).default(0),
    deductLeaves: zBool,
    weeklyOffDays: zJson(z.array(zInt(1, 7)).max(6)).default([]),
    visitsPerDay: zInt(1, 2).default(2),
    cooks: zBool,
    notes: zOptText(),
  })
  .refine((v) => !v.leavingDate || v.leavingDate >= v.joiningDate, { path: ["leavingDate"], message: "The leaving date must be after the joining date." });

export async function saveStaff(ctx: Ctx, id: string | undefined, input: z.output<typeof staffSchema>): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const data = {
      ...input,
      phone: input.phone ?? null,
      notes: input.notes ?? null,
      monthlySalary: fromPaise(input.monthlySalary),
      joiningDate: toDbDate(input.joiningDate),
      leavingDate: input.leavingDate ? toDbDate(input.leavingDate) : null,
    };
    let staffId = id;
    if (staffId) {
      const updated = await tx.householdStaff.updateMany({ where: { id: staffId, householdId: ctx.householdId }, data });
      if (!updated.count) throw notFound("That person");
    } else {
      staffId = (await tx.householdStaff.create({ data: { householdId: ctx.householdId, ...data } })).id;
    }
    await audit(tx, ctx, {
      action: id ? "staff.updated" : "staff.created",
      entityType: "HouseholdStaff",
      entityId: staffId,
      summary: `${id ? "Updated" : "Added"} ${input.name}’s details`,
    });
    return { id: staffId };
  });
}

export async function setStaffActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await transaction(async (tx) => {
    const staff = await ownStaff(tx, ctx, id);
    await tx.householdStaff.update({ where: { id }, data: { active } });
    await audit(tx, ctx, {
      action: active ? "staff.activated" : "staff.deactivated",
      entityType: "HouseholdStaff",
      entityId: id,
      summary: `${active ? "Reactivated" : "Deactivated"} ${staff.name}`,
    });
  });
}

async function ownStaff(tx: Tx, ctx: Ctx, id: string): Promise<HouseholdStaff> {
  const staff = await tx.householdStaff.findFirst({ where: { id, householdId: ctx.householdId } });
  if (!staff) throw notFound("That person");
  return staff;
}

// ── Attendance ──

const zMark = zEnum(ATTENDANCE).nullable().optional();
export const attendanceSchema = z.object({
  staffId: zId,
  date: zDate,
  /** The visits to change, each with its status or null to clear it. A visit left out stays as it is. */
  visits: zJson(z.object({ MORNING: zMark, EVENING: zMark })),
  notes: zOptText(200),
});

export async function markAttendance(ctx: Ctx, input: z.output<typeof attendanceSchema>, today = todayISO()): Promise<void> {
  await transaction(async (tx) => {
    const staff = await ownStaff(tx, ctx, input.staffId);
    if (input.date < toISO(staff.joiningDate)) throw new DomainError("BEFORE_JOINING", `${staff.name} joined on ${formatDate(staff.joiningDate)}.`);
    if (input.date > today && VISIT_KEYS.some((visit) => input.visits[visit] === "PRESENT" || input.visits[visit] === "ABSENT")) {
      throw new DomainError("FUTURE_DATE", "Only leave and holidays can be marked for future days.");
    }
    const period = await tx.staffSalaryPeriod.findUnique({
      where: { staffId_month: { staffId: staff.id, month: toDbDate(monthStart(monthOf(input.date))) } },
    });
    if (period?.finalizedAt) {
      throw new DomainError("PERIOD_FINAL", `${formatMonth(monthOf(input.date))} salary is finalised. Reopen it to change attendance.`);
    }
    const date = toDbDate(input.date);
    const before = new Map((await tx.staffAttendance.findMany({ where: { staffId: staff.id, date } })).map((a) => [a.visit, a]));
    // Visits given the same status share one line in the activity history.
    const changed = new Map<AttendanceStatus | null, Visit[]>();
    for (const visit of VISIT_KEYS) {
      const status = input.visits[visit];
      const old = before.get(visit);
      const notes = input.notes ?? null;
      if (status === undefined || (status === (old?.status ?? null) && (!old || notes === old.notes))) continue;
      const key = { staffId: staff.id, date, visit };
      if (status === null) {
        await tx.staffAttendance.deleteMany({ where: key });
      } else {
        const data = { status, notes, markedById: ctx.memberId };
        await tx.staffAttendance.upsert({
          where: { staffId_date_visit: key },
          update: data,
          create: { ...data, ...key, householdId: ctx.householdId },
        });
      }
      changed.set(status, [...(changed.get(status) ?? []), visit]);
    }
    for (const [status, visits] of changed) {
      const when = `${formatDate(input.date)}${visits.length === 1 ? ` (${VISITS[visits[0]].toLowerCase()})` : ""}`;
      await audit(tx, ctx, {
        action: "attendance.marked",
        entityType: "HouseholdStaff",
        entityId: staff.id,
        summary: status
          ? `Marked ${staff.name} ${ATTENDANCE[status].toLowerCase()} on ${when}`
          : `Cleared ${staff.name}’s attendance on ${when}`,
        metadata: before.size ? { before: Object.fromEntries(visits.map((visit) => [visit, before.get(visit)?.status ?? null])) } : undefined,
      });
    }
  });
}

// ── Jobs on each visit ──

export const dutySchema = z.object({
  staffId: zId,
  title: zText("the job", 60),
  visits: zJson(z.array(zEnum(VISITS)).min(1, "Choose at least one visit.").max(2)),
  weekdays: zJson(z.array(zInt(1, 7)).max(7)).default([]),
});

export async function saveDuty(ctx: Ctx, id: string | undefined, input: z.output<typeof dutySchema>): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const staff = await ownStaff(tx, ctx, input.staffId);
    const data = { title: input.title, visits: [...new Set(input.visits)], weekdays: input.weekdays.length === 7 ? [] : [...new Set(input.weekdays)].sort() };
    let dutyId = id;
    if (dutyId) {
      const updated = await tx.staffDuty.updateMany({ where: { id: dutyId, staffId: staff.id, householdId: ctx.householdId }, data });
      if (!updated.count) throw notFound("That job");
    } else {
      dutyId = (await tx.staffDuty.create({ data: { householdId: ctx.householdId, staffId: staff.id, ...data } })).id;
    }
    await audit(tx, ctx, { action: id ? "duty.updated" : "duty.created", entityType: "HouseholdStaff", entityId: staff.id, summary: `${id ? "Changed" : "Added"} ${staff.name}’s job “${input.title}”` });
    return { id: dutyId };
  });
}

/** Takes the job off the list from now on. Days already ticked stay in the history. */
export async function removeDuty(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const duty = await tx.staffDuty.findFirst({ where: { id, householdId: ctx.householdId, active: true }, include: { staff: true } });
    if (!duty) throw notFound("That job");
    await tx.staffDuty.update({ where: { id }, data: { active: false } });
    await audit(tx, ctx, { action: "duty.removed", entityType: "HouseholdStaff", entityId: duty.staffId, summary: `Removed ${duty.staff.name}’s job “${duty.title}”` });
  });
}

export const dutyDoneSchema = z.object({ dutyId: zId, date: zDate, visit: zEnum(VISITS), done: z.boolean() });

export async function setDutyDone(ctx: Ctx, input: z.output<typeof dutyDoneSchema>, today = todayISO()): Promise<void> {
  if (input.date > today) throw new DomainError("FUTURE_DATE", "Only today and earlier days can be ticked.");
  const duty = await db.staffDuty.findFirst({ where: { id: input.dutyId, householdId: ctx.householdId } });
  if (!duty) throw notFound("That job");
  const key = { dutyId: duty.id, date: toDbDate(input.date), visit: input.visit };
  // Ticks happen many times a day, so they stay out of the activity history.
  if (input.done) await db.staffDutyLog.createMany({ data: [{ ...key, householdId: ctx.householdId, markedById: ctx.memberId }], skipDuplicates: true });
  else await db.staffDutyLog.deleteMany({ where: key });
}

/** The jobs due on a day, with the visits already ticked. */
export async function listDuties(ctx: Ctx, date: string, staffId?: string) {
  const rows = await db.staffDuty.findMany({
    where: { householdId: ctx.householdId, staffId, active: true },
    include: { logs: { where: { date: toDbDate(date) } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((d) => ({
    id: d.id,
    staffId: d.staffId,
    title: d.title,
    visits: VISIT_KEYS.filter((v) => d.visits.includes(v)),
    weekdays: d.weekdays,
    onToday: d.weekdays.length === 0 || d.weekdays.includes(isoWeekday(date)),
    done: d.logs.map((l) => l.visit),
  }));
}
export type DutyDTO = Awaited<ReturnType<typeof listDuties>>[number];

// ── Salary ──

async function loadMonth(client: Tx, staff: HouseholdStaff, month: string, today: string) {
  const range = { gte: toDbDate(monthStart(month)), lte: toDbDate(monthEnd(month)) };
  const [attendance, period] = await Promise.all([
    client.staffAttendance.findMany({ where: { staffId: staff.id, date: range }, orderBy: { date: "asc" } }),
    client.staffSalaryPeriod.findUnique({
      where: { staffId_month: { staffId: staff.id, month: toDbDate(monthStart(month)) } },
      include: {
        payments: { include: { paidBy: { select: { displayName: true } } }, orderBy: [{ paidOn: "asc" }, { createdAt: "asc" }] },
      },
    }),
  ]);
  const marks = attendance.map((a) => ({ date: toISO(a.date), visit: a.visit, status: a.status, notes: a.notes }));
  const byDate = new Map<string, DayMarks & { date: string; notes: string | null }>();
  for (const { date, visit, status, notes } of marks) {
    const day = byDate.get(date) ?? { date, MORNING: null, EVENING: null, notes: null };
    byDate.set(date, { ...day, [visit]: status, notes: day.notes ?? notes });
  }
  // A finalised month keeps the figures it was finalised with, even if the salary changes later.
  const breakdown: SalaryBreakdown =
    period?.finalizedAt && period.breakdown
      ? (period.breakdown as unknown as SalaryBreakdown)
      : computeSalary({
          month,
          monthlySalaryPaise: toPaise(staff.monthlySalary),
          joiningDate: toISO(staff.joiningDate),
          leavingDate: toISO(staff.leavingDate),
          rules: staff,
          attendance: marks,
          adjustmentPaise: toPaise(period?.adjustment),
          today,
        });
  const payments = (period?.payments ?? []).filter((p) => !p.voidedAt);
  const paid = payments.reduce((sum, p) => sum + toPaise(p.amount), 0);
  return {
    month,
    days: [...byDate.values()],
    breakdown,
    adjustmentReason: period?.adjustmentReason ?? null,
    finalized: Boolean(period?.finalizedAt),
    paid,
    outstanding: breakdown.payablePaise - paid,
    dueDate: `${shiftMonth(month, 1)}-${String(Math.min(staff.salaryDueDay, daysInMonth(shiftMonth(month, 1)))).padStart(2, "0")}`,
    payments: payments.map((p) => ({
      id: p.id,
      amount: toPaise(p.amount),
      date: toISO(p.paidOn),
      by: p.paidBy.displayName,
      paymentMethod: p.paymentMethod,
      notes: p.notes,
    })),
  };
}
export type SalaryMonth = Awaited<ReturnType<typeof loadMonth>>;

export async function getStaffMonth(ctx: Ctx, staffId: string, month: string, today = todayISO()): Promise<SalaryMonth> {
  return loadMonth(db, await ownStaff(db, ctx, staffId), month, today);
}

/** Gets the month's salary row and locks it against parallel payments. */
async function lockPeriod(tx: Tx, ctx: Ctx, staff: HouseholdStaff, month: string) {
  const key = { staffId: staff.id, month: toDbDate(monthStart(month)) };
  await tx.staffSalaryPeriod.createMany({ data: [{ ...key, householdId: ctx.householdId }], skipDuplicates: true });
  const period = await tx.staffSalaryPeriod.findUniqueOrThrow({ where: { staffId_month: key } });
  await tx.$queryRaw`SELECT "id" FROM "StaffSalaryPeriod" WHERE "id" = ${period.id}::uuid FOR UPDATE`;
  return tx.staffSalaryPeriod.findUniqueOrThrow({ where: { id: period.id } });
}

function assertPayableMonth(staff: HouseholdStaff, month: string, today: string) {
  if (month < monthOf(toISO(staff.joiningDate))) throw new DomainError("BEFORE_JOINING", `${staff.name} had not joined in ${formatMonth(month)}.`);
  if (month > monthOf(today)) throw new DomainError("FUTURE_MONTH", "Salary can be recorded for the current month or earlier.");
}

export const adjustmentSchema = z.object({
  staffId: zId,
  month: zMonth,
  adjustment: zSignedMoney,
  adjustmentReason: zOptText(200),
});

/** A bonus (positive) or extra deduction (negative) on top of the calculated salary. */
export async function setAdjustment(ctx: Ctx, input: z.output<typeof adjustmentSchema>, today = todayISO()): Promise<void> {
  await transaction(async (tx) => {
    const staff = await ownStaff(tx, ctx, input.staffId);
    assertPayableMonth(staff, input.month, today);
    const period = await lockPeriod(tx, ctx, staff, input.month);
    if (period.finalizedAt) throw new DomainError("PERIOD_FINAL", "This month is finalised. Reopen it first.");
    await tx.staffSalaryPeriod.update({
      where: { id: period.id },
      data: { adjustment: fromPaise(input.adjustment), adjustmentReason: input.adjustmentReason ?? null },
    });
    const { outstanding } = await loadMonth(tx, staff, input.month, today);
    if (outstanding < 0) throw new DomainError("BELOW_PAID", "This would make the salary lower than what has already been paid.", "adjustment");
    await audit(tx, ctx, {
      action: "salary.adjusted",
      entityType: "HouseholdStaff",
      entityId: staff.id,
      summary: `Set a ${formatPaise(input.adjustment)} adjustment on ${staff.name}’s ${formatMonth(input.month)} salary`,
    });
  });
}

export async function setPeriodFinal(ctx: Ctx, staffId: string, month: string, final: boolean, today = todayISO()): Promise<void> {
  await transaction(async (tx) => {
    const staff = await ownStaff(tx, ctx, staffId);
    assertPayableMonth(staff, month, today);
    if (final && today < monthEnd(month)) throw new DomainError("MONTH_OPEN", `${formatMonth(month)} is not over yet.`);
    const period = await lockPeriod(tx, ctx, staff, month);
    if (Boolean(period.finalizedAt) === final) return;
    const { breakdown } = await loadMonth(tx, staff, month, today);
    await tx.staffSalaryPeriod.update({
      where: { id: period.id },
      data: final
        ? { finalizedAt: new Date(), payable: fromPaise(breakdown.payablePaise), breakdown }
        : { finalizedAt: null, payable: null },
    });
    await audit(tx, ctx, {
      action: final ? "salary.finalized" : "salary.reopened",
      entityType: "HouseholdStaff",
      entityId: staff.id,
      summary: `${final ? "Finalised" : "Reopened"} ${staff.name}’s ${formatMonth(month)} salary${final ? ` at ${formatPaise(breakdown.payablePaise)}` : ""}`,
    });
  });
}

export const salaryPaymentSchema = z.object({
  staffId: zId,
  month: zMonth,
  amount: zAmount,
  date: zDate,
  paidById: zId,
  paymentMethod: zPaymentMethod,
  notes: zOptText(300),
  split: zSplit,
  idempotencyKey: zIdempotencyKey,
});

/** Records salary handed over, with one linked expense. Cannot exceed what is payable. */
export async function paySalary(ctx: Ctx, input: z.output<typeof salaryPaymentSchema>, today = todayISO()): Promise<{ id: string }> {
  const { idempotencyKey } = input;
  return idempotent(
    async () =>
      idempotencyKey
        ? db.staffPayment.findFirst({ where: { householdId: ctx.householdId, idempotencyKey }, select: { id: true } })
        : null,
    () =>
      transaction(async (tx) => {
        const staff = await ownStaff(tx, ctx, input.staffId);
        assertPayableMonth(staff, input.month, today);
        await assertMembers(tx, ctx, [input.paidById]);
        const period = await lockPeriod(tx, ctx, staff, input.month);
        const { outstanding } = await loadMonth(tx, staff, input.month, today);
        if (outstanding <= 0) throw new DomainError("ALREADY_PAID", `${formatMonth(input.month)} salary is already fully paid.`);
        if (input.amount > outstanding) {
          throw new DomainError(
            "EXCESS_PAYMENT",
            `Only ${formatPaise(outstanding)} is left to pay for ${formatMonth(input.month)}. To pay more, add a bonus as an adjustment first.`,
            "amount",
          );
        }
        const expenseId = await insertExpense(tx, ctx, {
          title: `${staff.name}’s salary, ${formatMonth(input.month)}`,
          amount: input.amount,
          categoryId: await systemCategoryId(tx, ctx, "EXPENSE", "SALARY"),
          date: input.date,
          paidById: input.paidById,
          paymentMethod: input.paymentMethod,
          description: input.notes,
          split: input.split,
          source: "SALARY",
        });
        const payment = await tx.staffPayment.create({
          data: {
            householdId: ctx.householdId,
            staffId: staff.id,
            periodId: period.id,
            amount: fromPaise(input.amount),
            paidOn: toDbDate(input.date),
            paidById: input.paidById,
            paymentMethod: input.paymentMethod,
            notes: input.notes,
            expenseId,
            idempotencyKey,
          },
          select: { id: true },
        });
        await audit(tx, ctx, {
          action: "salary.paid",
          entityType: "HouseholdStaff",
          entityId: staff.id,
          summary: `Paid ${staff.name} ${formatPaise(input.amount)} for ${formatMonth(input.month)}`,
        });
        return payment;
      }),
  );
}

export async function voidSalaryPayment(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const payment = await tx.staffPayment.findFirst({ where: { id, householdId: ctx.householdId, voidedAt: null }, include: { staff: true } });
    if (!payment) throw notFound("That salary payment");
    await tx.staffPayment.update({ where: { id }, data: { voidedAt: new Date() } });
    await voidLinkedExpense(tx, ctx, payment.expenseId, "Salary payment removed");
    await audit(tx, ctx, {
      action: "salary.payment_voided",
      entityType: "HouseholdStaff",
      entityId: payment.staffId,
      summary: `Removed a ${formatPaise(toPaise(payment.amount))} salary payment to ${payment.staff.name}`,
    });
  });
}

// ── Reads ──

export async function listStaff(ctx: Ctx) {
  const rows = await db.householdStaff.findMany({
    where: { householdId: ctx.householdId },
    orderBy: [{ active: "desc" }, { joiningDate: "asc" }],
  });
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    phone: s.phone,
    monthlySalary: toPaise(s.monthlySalary),
    joiningDate: toISO(s.joiningDate),
    leavingDate: toISO(s.leavingDate),
    salaryDueDay: s.salaryDueDay,
    deductionMode: s.deductionMode,
    perDayBasis: s.perDayBasis,
    paidLeavesAllowed: s.paidLeavesAllowed,
    deductLeaves: s.deductLeaves,
    weeklyOffDays: s.weeklyOffDays,
    visitsPerDay: s.visitsPerDay,
    cooks: s.cooks,
    notes: s.notes,
    active: s.active,
  }));
}
export type StaffDTO = Awaited<ReturnType<typeof listStaff>>[number];

/** Unpaid salary for completed months, newest three, for reminders and the dashboard. */
export async function listSalaryDue(ctx: Ctx, today = todayISO()) {
  const staff = await db.householdStaff.findMany({ where: { householdId: ctx.householdId, active: true } });
  const due: { staffId: string; name: string; month: string; outstanding: number; dueDate: string }[] = [];
  for (const person of staff) {
    for (let back = 3; back >= 1; back -= 1) {
      const month = shiftMonth(monthOf(today), -back);
      if (month < monthOf(toISO(person.joiningDate))) continue;
      const { outstanding, dueDate } = await loadMonth(db, person, month, today);
      if (outstanding > 0) due.push({ staffId: person.id, name: person.name, month, outstanding, dueDate });
    }
  }
  return due;
}

export async function salaryHistory(ctx: Ctx, staffId: string, months = 6, today = todayISO()) {
  const staff = await ownStaff(db, ctx, staffId);
  const first = monthOf(toISO(staff.joiningDate));
  const wanted: string[] = [];
  for (let i = 0; i < months; i += 1) {
    const month = shiftMonth(monthOf(today), -i);
    if (month >= first) wanted.push(month);
  }
  const history = await Promise.all(wanted.map((month) => loadMonth(db, staff, month, today)));
  return history.map((h) => ({ month: h.month, payable: h.breakdown.payablePaise, paid: h.paid, outstanding: h.outstanding, finalized: h.finalized }));
}

