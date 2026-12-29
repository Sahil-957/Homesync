import "server-only";
import { z } from "zod";
import type { DeliveryKind } from "@/generated/prisma/enums";
import { DELIVERY_KINDS } from "@/lib/constants";
import { addDays, diffDays, eachDay, formatDate, formatMonth, monthEnd, monthOf, monthsBetween, monthStart, shiftMonth, toDbDate, todayISO, toISO } from "@/lib/dates";
import { formatPaise, fromPaise, toPaise } from "@/lib/money";
import { formatDelivered, fromMilli, toMilli } from "@/lib/units";
import { zAmount, zDate, zEnum, zId, zIdempotencyKey, zInt, zJson, zMoney, zMonth, zOptText, zQtyOrZero, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { deliveryDays, deliveryTotal, leftToPay, ROUNDING, termsOn, usualOn, type DeliveryTerms } from "@/server/domain/delivery";
import { DomainError, notFound } from "@/server/errors";
import { assertMembers, systemCategoryId } from "@/server/guards";
import { idempotent, insertExpense, voidLinkedExpense, zPaymentMethod, zSplit } from "@/server/services/expenses";

const CATEGORY: Record<DeliveryKind, string> = { MILK: "GROCERIES", WATER: "WATER", NEWSPAPER: "SUBSCRIPTION", TIFFIN: "GROCERIES", LAUNDRY: "CLEANING", OTHER: "OTHER" };

export const deliverySchema = z.object({
  kind: zEnum(DELIVERY_KINDS),
  name: zText("a name", 60),
  unitName: zText("what one is called, such as litre", 20),
  quantity: zQtyOrZero,
  unitPrice: zMoney,
  weekdays: zJson(z.array(zInt(1, 7)).max(7)).default([]),
  startDate: zDate,
  /** When editing: the day a new price or quantity starts. */
  from: zDate.optional(),
  vendorName: zOptText(80),
  vendorPhone: zOptText(20),
});

const include = {
  terms: { orderBy: { from: "asc" as const } },
  payments: { where: { voidedAt: null }, include: { paidBy: { select: { displayName: true } } }, orderBy: { paidOn: "asc" as const } },
};

const toTerms = (rows: { from: Date; quantity: { toString(): string }; unitPrice: { toString(): string }; weekdays: number[] }[]): DeliveryTerms[] =>
  rows.map((t) => ({ from: toISO(t.from), quantity: toMilli(t.quantity), unitPrice: toPaise(t.unitPrice), weekdays: t.weekdays }));

export async function saveDelivery(ctx: Ctx, id: string | undefined, input: z.output<typeof deliverySchema>, today = todayISO()): Promise<{ id: string }> {
  return transaction(async (tx) => {
    const weekdays = input.weekdays.length === 7 ? [] : [...new Set(input.weekdays)].sort();
    const terms = { quantity: fromMilli(input.quantity), unitPrice: fromPaise(input.unitPrice), weekdays };
    const data = {
      kind: input.kind,
      name: input.name,
      unitName: input.unitName,
      vendorName: input.vendorName ?? null,
      vendorPhone: input.vendorPhone ?? null,
      startDate: toDbDate(input.startDate),
    };
    let deliveryId = id;
    if (deliveryId) {
      const current = await lockDelivery(tx, ctx, deliveryId);
      if (current.endDate && toISO(current.endDate) < input.startDate) throw new DomainError("BAD_DATES", "It stopped before this start date.", "startDate");
      await tx.delivery.update({ where: { id: deliveryId }, data });
      const now = toTerms(current.terms).at(-1)!;
      if (now.quantity !== input.quantity || now.unitPrice !== input.unitPrice || now.weekdays.join() !== weekdays.join()) {
        const asked = input.from ?? today;
        const from = toDbDate(asked < input.startDate ? input.startDate : asked);
        await tx.deliveryTerm.deleteMany({ where: { deliveryId, from: { gte: from } } });
        await tx.deliveryTerm.create({ data: { deliveryId, from, ...terms } });
      }
    } else {
      deliveryId = (await tx.delivery.create({ data: { householdId: ctx.householdId, ...data, terms: { create: { from: toDbDate(input.startDate), ...terms } } } })).id;
    }
    await audit(tx, ctx, {
      action: id ? "delivery.updated" : "delivery.created",
      entityType: "Delivery",
      entityId: deliveryId,
      summary: `${id ? "Updated" : "Added"} the delivery “${input.name}” at ${formatPaise(input.unitPrice)} a ${input.unitName}`,
    });
    return { id: deliveryId };
  });
}

/** Locks the delivery so two people cannot pay or count the same day twice. */
async function lockDelivery(tx: Tx, ctx: Ctx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Delivery" WHERE "id" = ${id}::uuid AND "householdId" = ${ctx.householdId}::uuid FOR UPDATE`;
  const delivery = await tx.delivery.findFirst({ where: { id, householdId: ctx.householdId }, include: { terms: include.terms } });
  if (!delivery) throw notFound("That delivery");
  return delivery;
}

/** Stops it after `endDate`, or starts it again when there is none. */
export async function setDeliveryEnd(ctx: Ctx, id: string, endDate: string | null): Promise<void> {
  await transaction(async (tx) => {
    const delivery = await lockDelivery(tx, ctx, id);
    if (endDate && endDate < toISO(delivery.startDate)) throw new DomainError("BAD_DATES", `It started on ${formatDate(delivery.startDate)}, so it cannot stop before that.`, "endDate");
    await tx.delivery.update({ where: { id }, data: { endDate: endDate ? toDbDate(endDate) : null } });
    await audit(tx, ctx, {
      action: endDate ? "delivery.stopped" : "delivery.resumed",
      entityType: "Delivery",
      entityId: id,
      summary: endDate ? `Stopped “${delivery.name}” after ${formatDate(endDate)}` : `Started “${delivery.name}” again`,
    });
  });
}

/** Only for one added by mistake. Once something was paid, it can be stopped but not removed. */
export async function deleteDelivery(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const delivery = await lockDelivery(tx, ctx, id);
    if (await tx.deliveryPayment.count({ where: { deliveryId: id } })) {
      throw new DomainError("HAS_PAYMENTS", `“${delivery.name}” has payments, so it stays in your records. Stop it instead.`);
    }
    await tx.delivery.delete({ where: { id } });
    await audit(tx, ctx, { action: "delivery.deleted", entityType: "Delivery", entityId: id, summary: `Removed the delivery “${delivery.name}”` });
  });
}

export const deliveryDaysSchema = z.object({
  deliveryId: zId,
  from: zDate,
  to: zDate.optional(),
  /** Left out means back to the usual quantity. */
  quantity: zQtyOrZero.optional(),
});

/** Marks what really came on one day, or on every day of a stretch such as a holiday. */
export async function setDeliveryDays(ctx: Ctx, input: z.output<typeof deliveryDaysSchema>): Promise<void> {
  const to = input.to ?? input.from;
  if (to < input.from) throw new DomainError("BAD_DATES", "The last day must be on or after the first.", "to");
  if (diffDays(input.from, to) > 92) throw new DomainError("BAD_DATES", "Mark up to three months at a time.", "to");
  await transaction(async (tx) => {
    const delivery = await lockDelivery(tx, ctx, input.deliveryId);
    const start = toISO(delivery.startDate);
    const end = toISO(delivery.endDate);
    if (input.from < start || (end && to > end)) throw new DomainError("NOT_RUNNING", `“${delivery.name}” was not coming on ${formatDate(input.from < start ? input.from : to)}.`);
    const terms = toTerms(delivery.terms);
    const changed = input.quantity === undefined ? [] : eachDay(input.from, to).filter((date) => usualOn(terms, date) !== input.quantity);
    await tx.deliveryEntry.deleteMany({ where: { deliveryId: delivery.id, date: { gte: toDbDate(input.from), lte: toDbDate(to) } } });
    await tx.deliveryEntry.createMany({
      data: changed.map((date) => ({ householdId: ctx.householdId, deliveryId: delivery.id, date: toDbDate(date), quantity: fromMilli(input.quantity!) })),
    });
    const when = to === input.from ? `on ${formatDate(to)}` : `from ${formatDate(input.from)} to ${formatDate(to)}`;
    await audit(tx, ctx, {
      action: "delivery.marked",
      entityType: "Delivery",
      entityId: delivery.id,
      summary: input.quantity === undefined ? `Marked ${delivery.name} as usual ${when}` : input.quantity === 0 ? `Marked no ${delivery.name.toLowerCase()} ${when}` : `Marked ${formatDelivered(input.quantity, delivery.unitName)} of ${delivery.name.toLowerCase()} ${when}`,
    });
  });
}

/** One more arrived today. For things that come when asked, such as water cans. */
export async function addOneToday(ctx: Ctx, id: string, today = todayISO()): Promise<void> {
  await transaction(async (tx) => {
    const delivery = await lockDelivery(tx, ctx, id);
    if (today < toISO(delivery.startDate) || (delivery.endDate && today > toISO(delivery.endDate))) throw new DomainError("NOT_RUNNING", `“${delivery.name}” is not running today.`);
    const key = { deliveryId: id, date: toDbDate(today) };
    const entry = await tx.deliveryEntry.findUnique({ where: { deliveryId_date: key } });
    const quantity = (entry ? toMilli(entry.quantity) : usualOn(toTerms(delivery.terms), today)) + 1000;
    await tx.deliveryEntry.upsert({
      where: { deliveryId_date: key },
      update: { quantity: fromMilli(quantity) },
      create: { ...key, householdId: ctx.householdId, quantity: fromMilli(quantity) },
    });
    await audit(tx, ctx, { action: "delivery.marked", entityType: "Delivery", entityId: id, summary: `Added 1 ${delivery.unitName} of ${delivery.name.toLowerCase()} for ${formatDate(today)}` });
  });
}

export const deliveryPaymentSchema = z.object({
  deliveryId: zId,
  month: zMonth,
  amount: zAmount,
  date: zDate,
  paidById: zId,
  paymentMethod: zPaymentMethod,
  split: zSplit,
  idempotencyKey: zIdempotencyKey,
});

/** Records money given for a month, with one linked expense. */
export async function payDelivery(ctx: Ctx, input: z.output<typeof deliveryPaymentSchema>, today = todayISO()): Promise<{ id: string }> {
  const { idempotencyKey } = input;
  return idempotent(
    async () => (idempotencyKey ? db.deliveryPayment.findFirst({ where: { householdId: ctx.householdId, idempotencyKey }, select: { id: true } }) : null),
    () =>
      transaction(async (tx) => {
        const { name, kind } = await lockDelivery(tx, ctx, input.deliveryId);
        await assertMembers(tx, ctx, [input.paidById]);
        if (input.month > monthOf(today)) throw new DomainError("FUTURE_MONTH", "Pay for this month or an earlier one.");
        const [delivery] = await loadDeliveries(tx, ctx, input.month, input.month, input.deliveryId);
        const bill = monthBill(delivery, input.month, today);
        const most = bill.expected.amount - bill.paid;
        if (most <= 0 || (bill.paid > 0 && most < ROUNDING)) throw new DomainError("ALREADY_PAID", `${formatMonth(input.month)} is already paid.`);
        if (input.amount >= most + ROUNDING) {
          throw new DomainError("EXCESS_PAYMENT", `${name} comes to ${formatPaise(most)} for ${formatMonth(input.month)}. Correct the days or the price first if that is wrong.`, "amount");
        }
        const expenseId = await insertExpense(tx, ctx, {
          title: `${name}, ${formatMonth(input.month)}`,
          amount: input.amount,
          categoryId: await systemCategoryId(tx, ctx, "EXPENSE", CATEGORY[kind]),
          date: input.date,
          paidById: input.paidById,
          paymentMethod: input.paymentMethod,
          split: input.split,
          source: "DELIVERY",
        });
        const payment = await tx.deliveryPayment.create({
          data: {
            householdId: ctx.householdId,
            deliveryId: input.deliveryId,
            month: toDbDate(monthStart(input.month)),
            amount: fromPaise(input.amount),
            paidOn: toDbDate(input.date),
            paidById: input.paidById,
            paymentMethod: input.paymentMethod,
            expenseId,
            idempotencyKey,
          },
          select: { id: true },
        });
        await audit(tx, ctx, { action: "delivery.paid", entityType: "Delivery", entityId: input.deliveryId, summary: `Paid ${formatPaise(input.amount)} for ${name}, ${formatMonth(input.month)}` });
        return payment;
      }),
  );
}

export async function voidDeliveryPayment(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const payment = await tx.deliveryPayment.findFirst({ where: { id, householdId: ctx.householdId, voidedAt: null }, include: { delivery: true } });
    if (!payment) throw notFound("That payment");
    await tx.deliveryPayment.update({ where: { id }, data: { voidedAt: new Date() } });
    await voidLinkedExpense(tx, ctx, payment.expenseId, "Delivery payment removed");
    await audit(tx, ctx, {
      action: "delivery.payment_voided",
      entityType: "Delivery",
      entityId: payment.deliveryId,
      summary: `Removed a ${formatPaise(toPaise(payment.amount))} payment for ${payment.delivery.name}`,
    });
  });
}

// ── Reads ──

async function loadDeliveries(client: Tx, ctx: Ctx, fromMonth: string, toMonth: string, id?: string) {
  const rows = await client.delivery.findMany({
    where: { householdId: ctx.householdId, id, startDate: { lte: toDbDate(monthEnd(toMonth)) }, OR: [{ endDate: null }, { endDate: { gte: toDbDate(monthStart(fromMonth)) } }] },
    include: { ...include, entries: { where: { date: { gte: toDbDate(monthStart(fromMonth)), lte: toDbDate(monthEnd(toMonth)) } } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((d) => ({
    id: d.id,
    kind: d.kind,
    name: d.name,
    unitName: d.unitName,
    vendorName: d.vendorName,
    vendorPhone: d.vendorPhone,
    startDate: toISO(d.startDate),
    endDate: toISO(d.endDate),
    terms: toTerms(d.terms),
    entries: new Map(d.entries.map((e) => [toISO(e.date), toMilli(e.quantity)])),
    payments: d.payments.map((p) => ({ id: p.id, month: monthOf(toISO(p.month)), amount: toPaise(p.amount), date: toISO(p.paidOn), by: p.paidBy.displayName, paymentMethod: p.paymentMethod })),
  }));
}
type LoadedDelivery = Awaited<ReturnType<typeof loadDeliveries>>[number];

/** What a month comes to: delivered up to today, and expected by the end of it. */
function monthBill(delivery: LoadedDelivery, month: string, today: string) {
  const days = deliveryDays({ ...delivery, month });
  const soFar = deliveryTotal(days.filter((d) => d.date <= today));
  const payments = delivery.payments.filter((p) => p.month === month);
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  return { days, soFar, expected: deliveryTotal(days), payments, paid, left: leftToPay(soFar.amount, paid) };
}

export async function listDeliveries(ctx: Ctx, month: string, today = todayISO()) {
  const rows = await loadDeliveries(db, ctx, month, month);
  return rows.map(({ entries, payments, terms, ...delivery }) => {
    const { days, ...bill } = monthBill({ entries, payments, terms, ...delivery }, month, today);
    const now = termsOn(terms, today < delivery.startDate ? delivery.startDate : today);
    return {
      ...delivery,
      // The form edits the newest terms, even ones that start later.
      terms: terms.at(-1)!,
      now,
      running: !delivery.endDate || delivery.endDate >= today,
      today: days.find((d) => d.date === today) ?? null,
      days: days.map((d) => ({ date: d.date, usual: d.usual, quantity: d.quantity })),
      ...bill,
    };
  });
}
export type DeliveryDTO = Awaited<ReturnType<typeof listDeliveries>>[number];

/** Everything that came between two days, for the export. */
export async function deliveryHistory(ctx: Ctx, from: string, to: string, today = todayISO()) {
  const until = to < today ? to : today;
  if (until < from) return [];
  const rows = await loadDeliveries(db, ctx, monthOf(from), monthOf(until));
  return rows
    .flatMap((d) => monthsBetween(from, until).flatMap((month) => deliveryDays({ ...d, month })).map(({ date, quantity, unitPrice }) => ({ date, name: d.name, unitName: d.unitName, quantity, unitPrice, amount: Math.round((unitPrice * quantity) / 1000) })))
    .filter((day) => day.quantity > 0 && day.date >= from && day.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Finished months still to pay, newest three. */
export async function listDeliveryDue(ctx: Ctx, today = todayISO()) {
  const months = [3, 2, 1].map((back) => shiftMonth(monthOf(today), -back));
  const rows = await loadDeliveries(db, ctx, months[0], months[2]);
  return rows.flatMap((d) =>
    months
      .filter((month) => month >= monthOf(d.startDate) && (!d.endDate || month <= monthOf(d.endDate)))
      .map((month) => ({ id: d.id, kind: d.kind, name: d.name, month, left: monthBill(d, month, today).left, dueDate: addDays(monthEnd(month), 7) }))
      .filter((due) => due.left > 0),
  );
}

/** For the setup list and pages that only need to know whether there are any. */
export const countDeliveries = (ctx: Ctx) => db.delivery.count({ where: { householdId: ctx.householdId } });
