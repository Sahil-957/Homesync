import "server-only";
import { z } from "zod";
import { addDays, addMonths, monthOf, monthStart, shiftMonth, todayISO, toDbDate, toISO } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { zAmount, zDate, zEnum, zId, zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction } from "@/server/db";
import { DomainError, notFound } from "@/server/errors";
import { assertMembers, systemCategoryId } from "@/server/guards";
import { insertSchedule, rewriteSchedule, type ScheduleInput } from "@/server/services/bills";

export const rentSchema = z
  .object({
    propertyName: zText("the property name"),
    landlordName: zOptText(80),
    landlordContact: zOptText(40),
    monthlyRent: zAmount,
    startDate: zDate,
    endDate: zDate.optional(),
    firstDueDate: zDate,
    notes: zOptText(),
  })
  .refine((v) => !v.endDate || v.endDate > v.startDate, { path: ["endDate"], message: "The end date must be after the start date." })
  .refine((v) => !v.endDate || v.endDate >= v.firstDueDate, { path: ["firstDueDate"], message: "The first due date must be before the agreement ends." });
export type RentInput = z.output<typeof rentSchema>;

const toSchedule = (input: RentInput, categoryId: string): ScheduleInput => ({
  type: "RENT",
  name: "Rent",
  provider: input.landlordName,
  accountNumber: undefined,
  categoryId,
  frequency: "MONTHLY",
  estimatedAmount: input.monthlyRent,
  firstDueDate: input.firstDueDate,
  endDate: input.endDate,
  notes: undefined,
});

const rentData = (input: RentInput) => ({
  propertyName: input.propertyName,
  landlordName: input.landlordName ?? null,
  landlordContact: input.landlordContact ?? null,
  monthlyRent: fromPaise(input.monthlyRent),
  startDate: toDbDate(input.startDate),
  endDate: input.endDate ? toDbDate(input.endDate) : null,
  notes: input.notes ?? null,
});

export async function saveRentRecord(ctx: Ctx, id: string | undefined, input: RentInput, today = todayISO()): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const schedule = toSchedule(input, await systemCategoryId(tx, ctx, "EXPENSE", "RENT"));
    let recordId = id;
    if (recordId) {
      const current = await tx.rentRecord.findFirst({ where: { id: recordId, householdId: ctx.householdId } });
      if (!current) throw notFound("That rent agreement");
      await rewriteSchedule(tx, ctx, current.recurringBillId, schedule, today);
      await tx.rentRecord.update({ where: { id: recordId }, data: rentData(input) });
    } else {
      const active = await tx.rentRecord.count({ where: { householdId: ctx.householdId, active: true } });
      if (active) throw new DomainError("RENT_ACTIVE", "End the current rent agreement before adding a new one.");
      const recurringBillId = await insertSchedule(tx, ctx, schedule, today);
      const record = await tx.rentRecord.create({
        data: { householdId: ctx.householdId, recurringBillId, ...rentData(input) },
      });
      recordId = record.id;
    }
    await audit(tx, ctx, {
      action: id ? "rent.updated" : "rent.created",
      entityType: "RentRecord",
      entityId: recordId,
      summary: `${id ? "Updated" : "Added"} the rent agreement for ${input.propertyName} at ${formatPaise(input.monthlyRent)} a month`,
    });
    return { id: recordId };
  });
}

/** Stops future rent bills. Unpaid bills due after the end date are skipped. */
export async function endRentRecord(ctx: Ctx, id: string, endDate: string): Promise<void> {
  await transaction(async (tx) => {
    const record = await tx.rentRecord.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!record) throw notFound("That rent agreement");
    await tx.rentRecord.update({ where: { id }, data: { active: false, endDate: toDbDate(endDate) } });
    await tx.recurringBill.update({
      where: { id: record.recurringBillId },
      data: { active: false, endDate: toDbDate(endDate) },
    });
    await tx.billPayment.updateMany({
      where: { recurringBillId: record.recurringBillId, status: "PENDING", dueDate: { gte: toDbDate(addDays(endDate, 1)) } },
      data: { status: "CANCELLED" },
    });
    await audit(tx, ctx, {
      action: "rent.ended",
      entityType: "RentRecord",
      entityId: id,
      summary: `Ended the rent agreement for ${record.propertyName}`,
    });
  });
}

export const depositSchema = z.object({
  rentRecordId: zId,
  memberId: zId,
  direction: zEnum({ PAID: "Paid", REFUNDED: "Refunded" }),
  amount: zAmount,
  date: zDate,
  notes: zOptText(300),
});

export async function addDeposit(ctx: Ctx, input: z.output<typeof depositSchema>): Promise<void> {
  await transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "RentRecord" WHERE "id" = ${input.rentRecordId}::uuid FOR UPDATE`;
    const record = await tx.rentRecord.findFirst({
      where: { id: input.rentRecordId, householdId: ctx.householdId },
      include: { deposits: { where: { voidedAt: null } } },
    });
    if (!record) throw notFound("That rent agreement");
    await assertMembers(tx, ctx, [input.memberId]);
    if (input.direction === "REFUNDED") {
      const held = record.deposits.reduce((sum, d) => sum + (d.direction === "PAID" ? 1 : -1) * toPaise(d.amount), 0);
      if (input.amount > held) {
        throw new DomainError("EXCESS_REFUND", `The landlord holds ${formatPaise(held)}, so the refund cannot be more than that.`, "amount");
      }
    }
    await tx.deposit.create({
      data: {
        householdId: ctx.householdId,
        rentRecordId: record.id,
        memberId: input.memberId,
        direction: input.direction,
        amount: fromPaise(input.amount),
        date: toDbDate(input.date),
        notes: input.notes,
      },
    });
    await audit(tx, ctx, {
      action: "deposit.recorded",
      entityType: "RentRecord",
      entityId: record.id,
      summary: `Recorded a security deposit ${input.direction === "PAID" ? "payment" : "refund"} of ${formatPaise(input.amount)}`,
    });
  });
}

export async function voidDeposit(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const updated = await tx.deposit.updateMany({
      where: { id, householdId: ctx.householdId, voidedAt: null },
      data: { voidedAt: new Date() },
    });
    if (!updated.count) throw notFound("That deposit entry");
    await audit(tx, ctx, { action: "deposit.voided", entityType: "Deposit", entityId: id, summary: "Removed a security deposit entry" });
  });
}

export async function listRentRecords(ctx: Ctx) {
  const rows = await db.rentRecord.findMany({
    where: { householdId: ctx.householdId },
    include: {
      recurringBill: { select: { firstDueDate: true } },
      deposits: {
        where: { voidedAt: null },
        include: { member: { select: { displayName: true } } },
        orderBy: { date: "desc" },
      },
      documents: {
        where: { deletedAt: null },
        select: { id: true, name: true, currentVersion: true, versions: { select: { id: true, version: true } } },
      },
    },
    orderBy: [{ active: "desc" }, { startDate: "desc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    propertyName: r.propertyName,
    landlordName: r.landlordName,
    landlordContact: r.landlordContact,
    monthlyRent: toPaise(r.monthlyRent),
    startDate: toISO(r.startDate),
    endDate: toISO(r.endDate),
    firstDueDate: toISO(r.recurringBill.firstDueDate),
    notes: r.notes,
    active: r.active,
    depositHeld: r.deposits.reduce((sum, d) => sum + (d.direction === "PAID" ? 1 : -1) * toPaise(d.amount), 0),
    deposits: r.deposits.map((d) => ({
      id: d.id,
      member: d.member.displayName,
      direction: d.direction,
      amount: toPaise(d.amount),
      date: toISO(d.date),
      notes: d.notes,
    })),
    documents: r.documents.flatMap((d) => {
      const version = d.versions.find((v) => v.version === d.currentVersion);
      return version ? [{ id: d.id, name: d.name, versionId: version.id }] : [];
    }),
  }));
}
export type RentDTO = Awaited<ReturnType<typeof listRentRecords>>[number];

/** Rent month by month, ending with the newest month that has a bill. */
export async function rentYear(ctx: Ctx, today = todayISO()) {
  const rows = await db.billPayment.findMany({
    where: { householdId: ctx.householdId, type: "RENT", status: { not: "CANCELLED" }, dueDate: { gte: toDbDate(addMonths(monthStart(monthOf(today)), -11)) } },
    select: { id: true, dueDate: true, status: true, amount: true, paidDate: true },
    orderBy: { dueDate: "asc" },
  });
  const byMonth = new Map(rows.map((r) => [monthOf(toISO(r.dueDate)), r]));
  const newest = [...byMonth.keys()].at(-1);
  const end = newest && newest > monthOf(today) ? newest : monthOf(today);
  return Array.from({ length: 12 }, (_, i) => {
    const month = shiftMonth(end, i - 11);
    const bill = byMonth.get(month);
    const dueDate = bill ? toISO(bill.dueDate) : null;
    const state = !bill ? ("NONE" as const) : bill.status === "PAID" ? ("PAID" as const) : dueDate! < today ? ("OVERDUE" as const) : ("DUE" as const);
    return { month, state, amount: toPaise(bill?.amount), dueDate, paidDate: toISO(bill?.paidDate), late: Boolean(bill?.paidDate && bill.paidDate > bill.dueDate) };
  });
}
export type RentMonth = Awaited<ReturnType<typeof rentYear>>[number];

/** Everything a rent receipt states, for one paid month. */
export async function getRentReceipt(ctx: Ctx, billId: string) {
  const bill = await db.billPayment.findFirst({
    where: { id: billId, householdId: ctx.householdId, type: "RENT", status: "PAID" },
    include: {
      recurringBill: { include: { rentRecord: true } },
      paidBy: { select: { displayName: true } },
      expense: { select: { splits: { select: { memberId: true, amount: true, member: { select: { displayName: true, user: { select: { name: true } } } } }, orderBy: { member: { joinedAt: "asc" } } } } },
    },
  });
  if (!bill) return null;
  const agreement = bill.recurringBill?.rentRecord;
  return {
    id: bill.id,
    amount: toPaise(bill.amount),
    dueDate: toISO(bill.dueDate),
    paidDate: toISO(bill.paidDate)!,
    paymentMethod: bill.paymentMethod,
    reference: bill.reference,
    paidBy: bill.paidBy?.displayName ?? "",
    property: agreement?.propertyName ?? "",
    landlord: agreement?.landlordName ?? "",
    /** Each person’s part, so both can claim their own rent. */
    shares: (bill.expense?.splits ?? []).filter((s) => toPaise(s.amount) > 0).map((s) => ({ memberId: s.memberId, name: s.member.user.name, amount: toPaise(s.amount) })),
  };
}
