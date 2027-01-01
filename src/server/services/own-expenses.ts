import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { OwnExpenseKind } from "@/generated/prisma/enums";
import { OWN_KINDS } from "@/lib/constants";
import { monthEnd, monthStart, shiftMonth, todayISO, toDbDate, toISO } from "@/lib/dates";
import { fromPaise, toPaise } from "@/lib/money";
import { zAmount, zDate, zEnum, zIdempotencyKey, zOptText } from "@/lib/validation";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";
import { assertPastDay } from "@/server/guards";
import { idempotent } from "@/server/services/expenses";

/*
 * A person's own spending, such as transport and trips. Every query here is limited to the
 * signed-in member, not the household, and nothing is written to the shared activity log.
 */

export const ownExpenseSchema = z.object({
  amount: zAmount,
  kind: zEnum(OWN_KINDS),
  date: zDate,
  note: zOptText(120),
  trip: zOptText(60),
  idempotencyKey: zIdempotencyKey,
});
export type OwnExpenseInput = z.output<typeof ownExpenseSchema>;

/** Ignoring case is done with ILIKE, where % and _ would match other names. */
const sameTrip = (ctx: Ctx, name: string) => ({ memberId: ctx.memberId, trip: { equals: name.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const } });

async function columns(ctx: Ctx, input: OwnExpenseInput, today: string) {
  assertPastDay(input.date, today);
  // "goa" joins the trip already called "Goa".
  const known = input.trip ? await db.ownExpense.findFirst({ where: sameTrip(ctx, input.trip), select: { trip: true }, orderBy: { createdAt: "asc" } }) : null;
  return { amount: fromPaise(input.amount), kind: input.kind, date: toDbDate(input.date), note: input.note ?? null, trip: known?.trip ?? input.trip ?? null };
}

export async function saveOwnExpense(ctx: Ctx, id: string | undefined, input: OwnExpenseInput, today = todayISO()): Promise<{ id: string }> {
  const data = await columns(ctx, input, today);
  if (id) {
    const updated = await db.ownExpense.updateMany({ where: { id, memberId: ctx.memberId }, data });
    if (!updated.count) throw notFound("That expense");
    return { id };
  }
  const { idempotencyKey } = input;
  return idempotent(
    async () => (idempotencyKey ? db.ownExpense.findFirst({ where: { memberId: ctx.memberId, idempotencyKey }, select: { id: true } }) : null),
    () => db.ownExpense.create({ data: { ...data, memberId: ctx.memberId, idempotencyKey }, select: { id: true } }),
  );
}

export async function deleteOwnExpense(ctx: Ctx, id: string): Promise<void> {
  const removed = await db.ownExpense.deleteMany({ where: { id, memberId: ctx.memberId } });
  if (!removed.count) throw notFound("That expense");
}

// ── Reads ──

const during = (month: string) => ({ gte: toDbDate(monthStart(month)), lte: toDbDate(monthEnd(month)) });

async function list(where: Prisma.OwnExpenseWhereInput & { memberId: string }) {
  const rows = await db.ownExpense.findMany({ where, orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
  const expenses = rows.map((r) => ({ id: r.id, kind: r.kind, amount: toPaise(r.amount), date: toISO(r.date), note: r.note, trip: r.trip }));
  const kinds = new Map<OwnExpenseKind, number>();
  for (const e of expenses) kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + e.amount);
  return {
    expenses,
    total: expenses.reduce((sum, e) => sum + e.amount, 0),
    kinds: [...kinds].map(([kind, amount]) => ({ kind, amount })).sort((a, b) => b.amount - a.amount),
  };
}
export type OwnExpenseDTO = Awaited<ReturnType<typeof list>>["expenses"][number];

export async function ownSpend(ctx: Ctx, month: string): Promise<number> {
  return toPaise((await db.ownExpense.aggregate({ where: { memberId: ctx.memberId, date: during(month) }, _sum: { amount: true } }))._sum.amount);
}

/** Trips with their full cost, the latest first. */
export async function listTrips(ctx: Ctx) {
  const rows = await db.ownExpense.groupBy({
    by: ["trip"],
    where: { memberId: ctx.memberId, trip: { not: null } },
    _sum: { amount: true },
    _min: { date: true },
    _max: { date: true },
    orderBy: { _max: { date: "desc" } },
    take: 30,
  });
  return rows.map((r) => ({ name: r.trip!, total: toPaise(r._sum.amount), from: toISO(r._min.date!), to: toISO(r._max.date!) }));
}

export async function getOwnMonth(ctx: Ctx, month: string) {
  const [spending, before, share] = await Promise.all([
    list({ memberId: ctx.memberId, date: during(month) }),
    ownSpend(ctx, shiftMonth(month, -1)),
    db.expenseSplit.aggregate({ where: { memberId: ctx.memberId, expense: { householdId: ctx.householdId, voidedAt: null, expenseDate: during(month) } }, _sum: { amount: true } }),
  ]);
  return {
    ...spending,
    /** The month before, to compare with. */
    before,
    /** This person's part of the shared expenses, so they can see what the month cost them in all. */
    houseShare: toPaise(share._sum.amount),
  };
}

export const getTrip = (ctx: Ctx, name: string) => list(sameTrip(ctx, name));
