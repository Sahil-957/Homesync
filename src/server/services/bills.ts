import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { BillType } from "@/generated/prisma/enums";
import { BILL_TYPES, FREQUENCIES } from "@/lib/constants";
import { addDays, formatDate, toDbDate, todayISO, toISO } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { zAmount, zDate, zEnum, zId, zMoney, zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { occurrences } from "@/server/domain/recurrence";
import { DomainError, notFound } from "@/server/errors";
import { assertCategory, assertMembers, systemCategoryId } from "@/server/guards";
import { insertExpense, voidLinkedExpense, zPaymentMethod, zSplit } from "@/server/services/expenses";

/** Bills appear this many days before they are due. */
const HORIZON_DAYS = 45;

// ── Recurring schedules ──

export const scheduleSchema = z
  .object({
    type: zEnum(BILL_TYPES),
    name: zText("a name"),
    provider: zOptText(80),
    accountNumber: zOptText(60),
    categoryId: zId,
    frequency: zEnum(FREQUENCIES),
    estimatedAmount: zAmount,
    firstDueDate: zDate,
    endDate: zDate.optional(),
    notes: zOptText(),
  })
  .refine((v) => !v.endDate || v.endDate >= v.firstDueDate, {
    path: ["endDate"],
    message: "The end date must be on or after the first due date.",
  });
export type ScheduleInput = z.output<typeof scheduleSchema>;

const scheduleData = (input: ScheduleInput) => ({
  type: input.type,
  name: input.name,
  provider: input.provider ?? null,
  accountNumber: input.accountNumber ?? null,
  categoryId: input.categoryId,
  frequency: input.frequency,
  estimatedAmount: fromPaise(input.estimatedAmount),
  firstDueDate: toDbDate(input.firstDueDate),
  endDate: input.endDate ? toDbDate(input.endDate) : null,
  notes: input.notes ?? null,
});

export async function insertSchedule(tx: Tx, ctx: Ctx, input: ScheduleInput, today: string): Promise<string> {
  await assertCategory(tx, ctx, input.categoryId, "EXPENSE");
  const schedule = await tx.recurringBill.create({ data: { householdId: ctx.householdId, ...scheduleData(input) } });
  await generateBills(tx, ctx.householdId, today, schedule.id);
  return schedule.id;
}

/**
 * Saves the schedule, then brings unpaid bills that still show an estimate into line with it.
 * Bills for dates the schedule no longer has are removed, unless someone attached something to them.
 */
export async function rewriteSchedule(tx: Tx, ctx: Ctx, id: string, input: ScheduleInput, today: string): Promise<void> {
  await assertCategory(tx, ctx, input.categoryId, "EXPENSE");
  const updated = await tx.recurringBill.updateMany({ where: { id, householdId: ctx.householdId }, data: scheduleData(input) });
  if (!updated.count) throw notFound("That schedule");
  const open = await tx.billPayment.findMany({
    where: { recurringBillId: id, status: "PENDING", amountConfirmed: false },
    select: { id: true, periodKey: true },
  });
  const planned = new Map(
    occurrences({ ...input, through: addDays(today, HORIZON_DAYS) }).map((o) => [o.periodKey, o.dueDate]),
  );
  const dropped: string[] = [];
  for (const bill of open) {
    const dueDate = planned.get(bill.periodKey ?? "");
    if (!dueDate) {
      dropped.push(bill.id);
      continue;
    }
    await tx.billPayment.update({
      where: { id: bill.id },
      data: {
        type: input.type,
        title: input.name,
        dueDate: toDbDate(dueDate),
        estimatedAmount: fromPaise(input.estimatedAmount),
        amount: fromPaise(input.estimatedAmount),
      },
    });
  }
  // Deleted rather than skipped, so moving the date back creates them again.
  await tx.billPayment.deleteMany({
    where: { id: { in: dropped }, status: "PENDING", amountConfirmed: false, reading: null, documents: { none: { deletedAt: null } } },
  });
  await generateBills(tx, ctx.householdId, today, id);
}

export async function createSchedule(ctx: Ctx, input: ScheduleInput, today = todayISO()): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const id = await insertSchedule(tx, ctx, input, today);
    await audit(tx, ctx, {
      action: "schedule.created",
      entityType: "RecurringBill",
      entityId: id,
      summary: `Added the recurring bill “${input.name}”`,
    });
    return { id };
  });
}

export async function updateSchedule(ctx: Ctx, id: string, input: ScheduleInput, today = todayISO()): Promise<void> {
  await transaction(async (tx) => {
    const linked = await tx.rentRecord.findFirst({ where: { recurringBillId: id, householdId: ctx.householdId } });
    if (linked) throw new DomainError("RENT_SCHEDULE", "This schedule follows your rent agreement. Change it on the Rent page.");
    await rewriteSchedule(tx, ctx, id, input, today);
    await audit(tx, ctx, {
      action: "schedule.updated",
      entityType: "RecurringBill",
      entityId: id,
      summary: `Edited the recurring bill “${input.name}”`,
    });
  });
}

export async function setScheduleActive(ctx: Ctx, id: string, active: boolean, today = todayISO()): Promise<void> {
  await transaction(async (tx) => {
    const schedule = await tx.recurringBill.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!schedule) throw notFound("That schedule");
    await tx.recurringBill.update({ where: { id }, data: { active } });
    if (active) await generateBills(tx, ctx.householdId, today, id);
    await audit(tx, ctx, {
      action: active ? "schedule.resumed" : "schedule.paused",
      entityType: "RecurringBill",
      entityId: id,
      summary: `${active ? "Resumed" : "Paused"} the recurring bill “${schedule.name}”`,
    });
  });
}

/**
 * Creates any missing bills up to the horizon. Safe to run as often as you like:
 * the unique (schedule, period) index rejects repeats, even from parallel runs.
 */
export async function generateBills(tx: Tx, householdId: string, today: string, scheduleId?: string): Promise<number> {
  const schedules = await tx.recurringBill.findMany({
    where: { householdId, active: true, ...(scheduleId && { id: scheduleId }) },
  });
  const data = schedules.flatMap((s) =>
    occurrences({
      firstDueDate: toISO(s.firstDueDate),
      frequency: s.frequency,
      endDate: toISO(s.endDate),
      through: addDays(today, HORIZON_DAYS),
    }).map((o) => ({
      householdId,
      recurringBillId: s.id,
      type: s.type,
      title: s.name,
      periodKey: o.periodKey,
      dueDate: toDbDate(o.dueDate),
      estimatedAmount: s.estimatedAmount,
      amount: s.estimatedAmount,
    })),
  );
  if (data.length === 0) return 0;
  const { count } = await tx.billPayment.createMany({ data, skipDuplicates: true });
  return count;
}

// ── Bills ──

const readings = {
  previousReading: zMoney.optional(),
  currentReading: zMoney.optional(),
  readingDate: zDate.optional(),
};

export const billSchema = z
  .object({
    type: zEnum(BILL_TYPES),
    title: zText("a title"),
    amount: zAmount,
    billDate: zDate.optional(),
    dueDate: zDate,
    reference: zOptText(80),
    notes: zOptText(),
    ...readings,
  })
  .superRefine((v, ctx) => {
    const { previousReading: prev, currentReading: cur } = v;
    if ((prev === undefined) !== (cur === undefined)) {
      ctx.addIssue({ code: "custom", path: [prev === undefined ? "previousReading" : "currentReading"], message: "Enter both meter readings, or neither." });
    } else if (prev !== undefined && cur !== undefined && cur < prev) {
      ctx.addIssue({ code: "custom", path: ["currentReading"], message: "The current reading cannot be lower than the previous one." });
    }
  });
export type BillInput = z.output<typeof billSchema>;

const billData = (input: BillInput) => ({
  title: input.title,
  amount: fromPaise(input.amount),
  amountConfirmed: true,
  billDate: input.billDate ? toDbDate(input.billDate) : null,
  dueDate: toDbDate(input.dueDate),
  reference: input.reference ?? null,
  notes: input.notes ?? null,
});

/** Readings have two decimals like money, so they share its integer helpers. */
async function saveReading(tx: Tx, ctx: Ctx, billPaymentId: string, input: BillInput, today = todayISO()): Promise<void> {
  if (input.previousReading === undefined || input.currentReading === undefined) {
    await tx.utilityReading.deleteMany({ where: { billPaymentId } });
    return;
  }
  const data = {
    // A bill is read before it is due, so without its own date the reading is never put in the future.
    readingDate: toDbDate(input.readingDate ?? input.billDate ?? (input.dueDate < today ? input.dueDate : today)),
    previousReading: fromPaise(input.previousReading),
    currentReading: fromPaise(input.currentReading),
    unitsConsumed: fromPaise(input.currentReading - input.previousReading),
  };
  await tx.utilityReading.upsert({
    where: { billPaymentId },
    update: data,
    create: { ...data, billPaymentId, householdId: ctx.householdId },
  });
}

export async function createBill(ctx: Ctx, input: BillInput): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const bill = await tx.billPayment.create({
      data: { householdId: ctx.householdId, type: input.type, ...billData(input) },
      select: { id: true },
    });
    await saveReading(tx, ctx, bill.id, input);
    await audit(tx, ctx, {
      action: "bill.created",
      entityType: "BillPayment",
      entityId: bill.id,
      summary: `Added the bill “${input.title}” for ${formatPaise(input.amount)}, due ${formatDate(input.dueDate)}`,
    });
    return bill;
  });
}

/** Locks the bill so two people cannot pay or edit it at the same moment. */
async function lockBill(tx: Tx, ctx: Ctx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "BillPayment" WHERE "id" = ${id}::uuid AND "householdId" = ${ctx.householdId}::uuid FOR UPDATE`;
  const bill = await tx.billPayment.findFirst({ where: { id, householdId: ctx.householdId }, include: { recurringBill: true } });
  if (!bill) throw notFound("That bill");
  return bill;
}

export async function updateBill(ctx: Ctx, id: string, input: BillInput): Promise<void> {
  await transaction(async (tx) => {
    const bill = await lockBill(tx, ctx, id);
    if (bill.status !== "PENDING") {
      throw new DomainError("BILL_CLOSED", "Only unpaid bills can be edited. Undo the payment first.");
    }
    await tx.billPayment.update({ where: { id }, data: { type: input.type, ...billData(input) } });
    await saveReading(tx, ctx, id, input);
    await audit(tx, ctx, {
      action: "bill.updated",
      entityType: "BillPayment",
      entityId: id,
      summary: `Updated the bill “${input.title}” to ${formatPaise(input.amount)}`,
      metadata: { before: { amount: bill.amount.toString(), dueDate: toISO(bill.dueDate) } },
    });
  });
}

export async function setBillCancelled(ctx: Ctx, id: string, cancelled: boolean): Promise<void> {
  await transaction(async (tx) => {
    const bill = await lockBill(tx, ctx, id);
    if (bill.status === "PAID") throw new DomainError("BILL_CLOSED", "This bill is paid. Undo the payment first.");
    await tx.billPayment.update({ where: { id }, data: { status: cancelled ? "CANCELLED" : "PENDING" } });
    await audit(tx, ctx, {
      action: cancelled ? "bill.cancelled" : "bill.reopened",
      entityType: "BillPayment",
      entityId: id,
      summary: `${cancelled ? "Skipped" : "Reopened"} the bill “${bill.title}”`,
    });
  });
}

export const payBillSchema = z.object({
  amount: zAmount,
  paidDate: zDate,
  paidById: zId,
  paymentMethod: zPaymentMethod,
  reference: zOptText(80),
  split: zSplit,
});

const BILL_CATEGORY: Record<BillType, string> = {
  RENT: "RENT",
  ELECTRICITY: "ELECTRICITY",
  WATER: "WATER",
  INTERNET: "INTERNET",
  GAS: "GAS",
  SUBSCRIPTION: "SUBSCRIPTION",
  OTHER: "OTHER",
};

/** Marks a bill paid and records exactly one linked expense. */
export async function payBill(ctx: Ctx, id: string, input: z.output<typeof payBillSchema>): Promise<{ expenseId: string }> {
  return transaction(async (tx) => {
    const bill = await lockBill(tx, ctx, id);
    if (bill.status === "PAID") throw new DomainError("ALREADY_PAID", "This bill has already been marked as paid.");
    if (bill.status === "CANCELLED") throw new DomainError("BILL_CLOSED", "This bill was skipped. Reopen it before paying.");
    await assertMembers(tx, ctx, [input.paidById]);
    const expenseId = await insertExpense(tx, ctx, {
      title: `${bill.title} (due ${formatDate(bill.dueDate)})`,
      amount: input.amount,
      categoryId: bill.recurringBill?.categoryId ?? (await systemCategoryId(tx, ctx, "EXPENSE", BILL_CATEGORY[bill.type])),
      date: input.paidDate,
      paidById: input.paidById,
      paymentMethod: input.paymentMethod,
      split: input.split,
      source: "BILL",
    });
    await tx.billPayment.update({
      where: { id },
      data: {
        status: "PAID",
        amount: fromPaise(input.amount),
        amountConfirmed: true,
        paidDate: toDbDate(input.paidDate),
        paidById: input.paidById,
        paymentMethod: input.paymentMethod,
        reference: input.reference ?? bill.reference,
        expenseId,
      },
    });
    await audit(tx, ctx, {
      action: "bill.paid",
      entityType: "BillPayment",
      entityId: id,
      summary: `Paid “${bill.title}”: ${formatPaise(input.amount)}`,
    });
    return { expenseId };
  });
}

export async function undoBillPayment(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const bill = await lockBill(tx, ctx, id);
    if (bill.status !== "PAID" || !bill.expenseId) throw new DomainError("NOT_PAID", "This bill is not marked as paid.");
    await voidLinkedExpense(tx, ctx, bill.expenseId, "Bill payment undone");
    await tx.billPayment.update({
      where: { id },
      data: { status: "PENDING", paidDate: null, paidById: null, paymentMethod: null, expenseId: null },
    });
    await audit(tx, ctx, {
      action: "bill.payment_undone",
      entityType: "BillPayment",
      entityId: id,
      summary: `Undid the payment of “${bill.title}” (${formatPaise(toPaise(bill.amount))})`,
      metadata: { expenseId: bill.expenseId },
    });
  });
}

// ── Reads ──

const billInclude = {
  paidBy: { select: { displayName: true } },
  recurringBill: { select: { name: true } },
  reading: true,
  documents: {
    where: { deletedAt: null },
    select: { id: true, name: true, currentVersion: true, versions: { select: { id: true, version: true } } },
  },
} satisfies Prisma.BillPaymentInclude;

function toBillDTO(b: Prisma.BillPaymentGetPayload<{ include: typeof billInclude }>, today: string) {
  const dueDate = toISO(b.dueDate);
  return {
    id: b.id,
    type: b.type,
    title: b.title,
    recurring: Boolean(b.recurringBillId),
    billDate: toISO(b.billDate),
    dueDate,
    amount: toPaise(b.amount),
    estimated: !b.amountConfirmed,
    status: b.status,
    overdue: b.status === "PENDING" && dueDate < today,
    paidDate: toISO(b.paidDate),
    paidBy: b.paidBy?.displayName ?? null,
    paymentMethod: b.paymentMethod,
    reference: b.reference,
    notes: b.notes,
    reading: b.reading
      ? {
          previous: toPaise(b.reading.previousReading),
          current: toPaise(b.reading.currentReading),
          units: toPaise(b.reading.unitsConsumed),
          date: toISO(b.reading.readingDate),
        }
      : null,
    documents: b.documents.flatMap((d) => {
      const version = d.versions.find((v) => v.version === d.currentVersion);
      return version ? [{ id: d.id, name: d.name, versionId: version.id }] : [];
    }),
  };
}
export type BillDTO = ReturnType<typeof toBillDTO>;

export async function listBills(
  ctx: Ctx,
  filters: { status: "PENDING" | "PAID" | "CANCELLED"; type?: BillType; take?: number; dueBy?: string },
  today = todayISO(),
): Promise<BillDTO[]> {
  const rows = await db.billPayment.findMany({
    where: {
      householdId: ctx.householdId,
      status: filters.status,
      type: filters.type,
      ...(filters.dueBy && { dueDate: { lte: toDbDate(filters.dueBy) } }),
    },
    include: billInclude,
    orderBy: filters.status === "PENDING" ? { dueDate: "asc" } : [{ paidDate: "desc" }, { dueDate: "desc" }],
    take: filters.take ?? 100,
  });
  return rows.map((row) => toBillDTO(row, today));
}

export async function listSchedules(ctx: Ctx) {
  const rows = await db.recurringBill.findMany({
    where: { householdId: ctx.householdId },
    include: { category: { select: { id: true, name: true } }, rentRecord: { select: { id: true } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  return rows.map((s) => ({
    id: s.id,
    type: s.type,
    name: s.name,
    provider: s.provider,
    accountNumber: s.accountNumber,
    category: s.category,
    frequency: s.frequency,
    estimatedAmount: toPaise(s.estimatedAmount),
    firstDueDate: toISO(s.firstDueDate),
    endDate: toISO(s.endDate),
    active: s.active,
    notes: s.notes,
    isRent: Boolean(s.rentRecord),
  }));
}
export type ScheduleDTO = Awaited<ReturnType<typeof listSchedules>>[number];

/** What someone last read off the meter themselves, shown beside the bill form. */
export async function lastNotedMeter(ctx: Ctx): Promise<{ reading: number; date: string } | null> {
  const noted = await db.meterReading.findFirst({ where: { householdId: ctx.householdId }, orderBy: { date: "desc" } });
  return noted && { reading: toPaise(noted.reading), date: toISO(noted.date) };
}

/** Latest electricity reading, used to prefill the next bill. */
export async function lastMeterReading(ctx: Ctx): Promise<number | null> {
  const reading = await db.utilityReading.findFirst({
    where: { householdId: ctx.householdId, billPayment: { type: "ELECTRICITY", status: { not: "CANCELLED" } } },
    orderBy: [{ readingDate: "desc" }, { createdAt: "desc" }],
  });
  return reading ? toPaise(reading.currentReading) : null;
}
