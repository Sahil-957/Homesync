import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { ExpenseSource, PaymentMethod } from "@/generated/prisma/enums";
import { PAYMENT_METHODS } from "@/lib/constants";
import { formatDate, toDbDate, toISO } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { zAmount, zBool, zDate, zEnum, zId, zIdempotencyKey, zJson, zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { computeSplits, type SplitConfig } from "@/server/domain/splits";
import { DomainError, isUniqueViolation, notFound } from "@/server/errors";
import { assertCategory, assertMembers } from "@/server/guards";

// ── Input ──

/** Shape submitted by the split editor. Values are percentages or rupees, depending on `type`. */
export const zSplit = zJson(
  z
    .object({
      scope: z.enum(["SHARED", "INDIVIDUAL"]),
      type: z.enum(["EQUAL", "PERCENTAGE", "CUSTOM"]).default("EQUAL"),
      ownerId: zId.optional(),
      shares: z.array(z.object({ memberId: zId, value: z.string().default("") })).default([]),
    })
    .transform((input, issues): SplitConfig => {
      const fail = (message: string) => {
        issues.addIssue({ code: "custom", message });
        return z.NEVER;
      };
      if (input.scope === "INDIVIDUAL") {
        return input.ownerId ? { scope: "INDIVIDUAL", ownerId: input.ownerId } : fail("Choose whose expense this is.");
      }
      if (input.shares.length === 0) return fail("Choose at least one person to share this with.");
      if (input.type === "EQUAL") {
        return { scope: "SHARED", type: "EQUAL", memberIds: input.shares.map((s) => s.memberId) };
      }
      const values = input.shares.map((s) => ({ memberId: s.memberId, value: s.value.replace(/[%₹,\s]/g, "") || "0" }));
      if (values.some((s) => !/^\d{1,9}(\.\d{1,2})?$/.test(s.value))) return fail("Enter each person's share as a number.");
      // Percentages have at most two decimals, so ×100 gives whole basis points, the same scale as paise.
      return input.type === "PERCENTAGE"
        ? { scope: "SHARED", type: "PERCENTAGE", shares: values.map((s) => ({ memberId: s.memberId, basisPoints: toPaise(s.value) })) }
        : { scope: "SHARED", type: "CUSTOM", shares: values.map((s) => ({ memberId: s.memberId, amountPaise: toPaise(s.value) })) };
    }),
);

export const zPaymentMethod = zEnum(PAYMENT_METHODS);

export const expenseSchema = z.object({
  title: zText("a title"),
  amount: zAmount,
  categoryId: zId,
  date: zDate,
  paidById: zId,
  paymentMethod: zPaymentMethod,
  description: zOptText(),
  split: zSplit,
  allowDuplicate: zBool,
  idempotencyKey: zIdempotencyKey,
});
export type ExpenseInput = z.output<typeof expenseSchema>;

// ── Building blocks used by every module that spends money ──

export type NewExpense = {
  title: string;
  amount: number;
  categoryId: string;
  date: string;
  paidById: string;
  paymentMethod: PaymentMethod;
  description?: string;
  split: SplitConfig;
  source: ExpenseSource;
  idempotencyKey?: string;
};

const splitMemberIds = (split: SplitConfig): string[] => {
  if (split.scope === "INDIVIDUAL") return [split.ownerId];
  return split.type === "EQUAL" ? split.memberIds : split.shares.map((s) => s.memberId);
};

const splitColumns = (split: SplitConfig) => ({
  scope: split.scope,
  splitType: split.scope === "SHARED" ? split.type : ("EQUAL" as const),
});

const splitRows = (amount: number, split: SplitConfig) =>
  computeSplits(amount, split).map((line) => ({
    memberId: line.memberId,
    amount: fromPaise(line.amountPaise),
    percentage: line.percentage,
  }));

/** Creates an expense and its splits inside the caller's transaction. */
export async function insertExpense(tx: Tx, ctx: Ctx, input: NewExpense): Promise<string> {
  await assertCategory(tx, ctx, input.categoryId, "EXPENSE");
  await assertMembers(tx, ctx, [input.paidById, ...splitMemberIds(input.split)]);
  const expense = await tx.expense.create({
    data: {
      householdId: ctx.householdId,
      title: input.title,
      amount: fromPaise(input.amount),
      categoryId: input.categoryId,
      expenseDate: toDbDate(input.date),
      paidById: input.paidById,
      paymentMethod: input.paymentMethod,
      description: input.description,
      ...splitColumns(input.split),
      source: input.source,
      createdById: ctx.memberId,
      idempotencyKey: input.idempotencyKey,
      splits: { create: splitRows(input.amount, input.split) },
    },
    select: { id: true },
  });
  return expense.id;
}

/** Replaces an expense's details and splits inside the caller's transaction. */
export async function rewriteExpense(
  tx: Tx,
  ctx: Ctx,
  expenseId: string,
  input: Omit<NewExpense, "source" | "idempotencyKey">,
): Promise<void> {
  await assertCategory(tx, ctx, input.categoryId, "EXPENSE");
  await assertMembers(tx, ctx, [input.paidById, ...splitMemberIds(input.split)]);
  await tx.expenseSplit.deleteMany({ where: { expenseId } });
  await tx.expense.update({
    where: { id: expenseId, householdId: ctx.householdId },
    data: {
      title: input.title,
      amount: fromPaise(input.amount),
      categoryId: input.categoryId,
      expenseDate: toDbDate(input.date),
      paidById: input.paidById,
      paymentMethod: input.paymentMethod,
      description: input.description ?? null,
      ...splitColumns(input.split),
      splits: { create: splitRows(input.amount, input.split) },
    },
  });
}

export async function voidLinkedExpense(tx: Tx, ctx: Ctx, expenseId: string, reason: string): Promise<void> {
  await tx.expense.update({
    where: { id: expenseId, householdId: ctx.householdId },
    data: { voidedAt: new Date(), voidReason: reason },
  });
}

/** Returns the earlier result when the same form is submitted twice. */
export async function idempotent<T>(find: () => Promise<T | null>, create: () => Promise<T>): Promise<T> {
  const existing = await find();
  if (existing) return existing;
  try {
    return await create();
  } catch (error) {
    // The other copy may have been saved while this one waited, and then this one is told “already paid”.
    if (isUniqueViolation(error) || error instanceof DomainError) {
      const winner = await find();
      if (winner) return winner;
    }
    throw error;
  }
}

// ── Expense module ──

export async function createExpense(ctx: Ctx, input: ExpenseInput): Promise<{ id: string }> {
  const { idempotencyKey } = input;
  return idempotent(
    async () =>
      idempotencyKey
        ? db.expense.findFirst({ where: { householdId: ctx.householdId, idempotencyKey }, select: { id: true } })
        : null,
    () =>
      transaction(async (tx) => {
        if (!input.allowDuplicate) {
          const twin = await tx.expense.findFirst({
            where: {
              householdId: ctx.householdId,
              voidedAt: null,
              amount: fromPaise(input.amount),
              expenseDate: toDbDate(input.date),
              categoryId: input.categoryId,
              paidById: input.paidById,
            },
            select: { title: true },
          });
          if (twin) {
            throw new DomainError(
              "POSSIBLE_DUPLICATE",
              `“${twin.title}” for ${formatPaise(input.amount)} on ${formatDate(input.date)} is already recorded with the same category and payer.`,
            );
          }
        }
        const id = await insertExpense(tx, ctx, { ...input, source: "MANUAL" });
        await audit(tx, ctx, {
          action: "expense.created",
          entityType: "Expense",
          entityId: id,
          summary: `Added expense “${input.title}” for ${formatPaise(input.amount)}`,
        });
        return { id };
      }),
  );
}

const LOCKED_MESSAGE: Record<Exclude<ExpenseSource, "MANUAL">, string> = {
  PURCHASE: "the grocery purchase",
  BILL: "the bill",
  SALARY: "the salary payment",
  MAINTENANCE: "the maintenance task",
  DELIVERY: "the delivery payment",
};

export async function updateExpense(ctx: Ctx, id: string, input: ExpenseInput): Promise<void> {
  await transaction(async (tx) => {
    const current = await tx.expense.findFirst({
      where: { id, householdId: ctx.householdId },
      include: { splits: true },
    });
    if (!current) throw notFound("That expense");
    if (current.voidedAt) throw new DomainError("VOIDED", "Restore this expense before editing it.");
    if (current.source !== "MANUAL") {
      const changed =
        toPaise(current.amount) !== input.amount ||
        toISO(current.expenseDate) !== input.date ||
        current.paidById !== input.paidById ||
        current.paymentMethod !== input.paymentMethod;
      if (changed) {
        throw new DomainError(
          "LINKED_EXPENSE",
          `The amount, date and payer come from ${LOCKED_MESSAGE[current.source]}. Change them there so both stay in step.`,
        );
      }
    }
    await rewriteExpense(tx, ctx, id, input);
    await audit(tx, ctx, {
      action: "expense.updated",
      entityType: "Expense",
      entityId: id,
      summary: `Edited expense “${input.title}”`,
      metadata: {
        before: {
          title: current.title,
          amount: current.amount.toString(),
          date: toISO(current.expenseDate),
          paidById: current.paidById,
          splits: current.splits.map((s) => ({ memberId: s.memberId, amount: s.amount.toString() })),
        },
        after: { title: input.title, amount: fromPaise(input.amount), date: input.date, paidById: input.paidById },
      },
    });
  });
}

export async function setExpenseVoided(ctx: Ctx, id: string, voided: boolean, reason?: string): Promise<void> {
  await transaction(async (tx) => {
    const expense = await tx.expense.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!expense) throw notFound("That expense");
    if (expense.source !== "MANUAL") {
      throw new DomainError("LINKED_EXPENSE", `This expense belongs to ${LOCKED_MESSAGE[expense.source]}. Remove it there instead.`);
    }
    if (Boolean(expense.voidedAt) === voided) return;
    await tx.expense.update({
      where: { id },
      data: { voidedAt: voided ? new Date() : null, voidReason: voided ? (reason ?? null) : null },
    });
    await audit(tx, ctx, {
      action: voided ? "expense.voided" : "expense.restored",
      entityType: "Expense",
      entityId: id,
      summary: `${voided ? "Removed" : "Restored"} expense “${expense.title}” (${formatPaise(toPaise(expense.amount))})`,
      metadata: reason ? { reason } : undefined,
    });
  });
}

// ── Reads ──

export const expenseInclude = {
  category: { select: { id: true, name: true, systemKey: true } },
  paidBy: { select: { id: true, displayName: true } },
  splits: { include: { member: { select: { displayName: true } } }, orderBy: { member: { joinedAt: "asc" } } },
  attachments: {
    where: { document: { deletedAt: null } },
    select: { document: { select: { id: true, name: true, currentVersion: true, versions: { select: { id: true, version: true } } } } },
  },
  purchase: { select: { id: true } },
  billPayment: { select: { id: true } },
  staffPayment: { select: { staffId: true } },
  maintenanceExpense: { select: { taskId: true } },
  deliveryPayment: { select: { month: true } },
} satisfies Prisma.ExpenseInclude;

type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

export function toExpenseDTO(row: ExpenseRow) {
  const sourceHref = row.purchase
    ? `/purchases/${row.purchase.id}`
    : row.billPayment
      ? "/bills?view=paid"
      : row.staffPayment
        ? "/maid"
        : row.maintenanceExpense
          ? `/maintenance?open=${row.maintenanceExpense.taskId}`
          : row.deliveryPayment
            ? `/deliveries?month=${toISO(row.deliveryPayment.month).slice(0, 7)}`
            : null;
  return {
    id: row.id,
    title: row.title,
    amount: toPaise(row.amount),
    date: toISO(row.expenseDate),
    category: row.category,
    paidBy: { id: row.paidBy.id, name: row.paidBy.displayName },
    paymentMethod: row.paymentMethod,
    description: row.description,
    scope: row.scope,
    splitType: row.splitType,
    source: row.source,
    sourceHref,
    splits: row.splits.map((s) => ({
      memberId: s.memberId,
      name: s.member.displayName,
      amount: toPaise(s.amount),
      percentage: s.percentage ? s.percentage.toString() : null,
    })),
    attachments: row.attachments.flatMap(({ document: d }) => {
      const version = d.versions.find((v) => v.version === d.currentVersion);
      return version ? [{ id: d.id, name: d.name, versionId: version.id }] : [];
    }),
    voided: Boolean(row.voidedAt),
    voidReason: row.voidReason,
  };
}
export type ExpenseDTO = ReturnType<typeof toExpenseDTO>;

export type ExpenseFilters = {
  q?: string;
  categoryId?: string;
  memberId?: string;
  scope?: "SHARED" | "INDIVIDUAL";
  from?: string;
  to?: string;
  voided?: boolean;
  page?: number;
};

export const EXPENSES_PER_PAGE = 30;

export async function listExpenses(ctx: Ctx, filters: ExpenseFilters) {
  const where: Prisma.ExpenseWhereInput = {
    householdId: ctx.householdId,
    voidedAt: filters.voided ? { not: null } : null,
    ...(filters.q && {
      OR: [
        { title: { contains: filters.q, mode: "insensitive" } },
        { description: { contains: filters.q, mode: "insensitive" } },
      ],
    }),
    ...(filters.categoryId && { categoryId: filters.categoryId }),
    ...(filters.memberId && { paidById: filters.memberId }),
    ...(filters.scope && { scope: filters.scope }),
    ...((filters.from || filters.to) && {
      expenseDate: {
        ...(filters.from && { gte: toDbDate(filters.from) }),
        ...(filters.to && { lte: toDbDate(filters.to) }),
      },
    }),
  };
  const page = Math.max(1, filters.page ?? 1);
  const [rows, summary] = await Promise.all([
    db.expense.findMany({
      where,
      include: expenseInclude,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * EXPENSES_PER_PAGE,
      take: EXPENSES_PER_PAGE,
    }),
    db.expense.aggregate({ where, _sum: { amount: true }, _count: true }),
  ]);
  return {
    expenses: rows.map(toExpenseDTO),
    count: summary._count,
    total: toPaise(summary._sum.amount),
    page,
    pages: Math.max(1, Math.ceil(summary._count / EXPENSES_PER_PAGE)),
  };
}
