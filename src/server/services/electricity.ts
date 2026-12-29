import "server-only";
import { z } from "zod";
import { diffDays, formatDate, monthOf, shiftMonth, toDbDate, todayISO, toISO } from "@/lib/dates";
import { fromPaise, toPaise } from "@/lib/money";
import { formatUnits } from "@/lib/units";
import { zAmount, zBool, zDate, zMoney } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction } from "@/server/db";
import { estimateBill, unitsSince, type BilledUse } from "@/server/domain/electricity";
import { DomainError, notFound } from "@/server/errors";

/** Readings have two decimals like money, so they share its integer helpers. */
export const meterSchema = z.object({ date: zDate, reading: zMoney, newMeter: zBool, allowJump: zBool });

/** More than this many units a day is far beyond a home, so it is probably a typing mistake. */
const MOST_UNITS_A_DAY = 80;

/** Notes the meter for a day. Noting the same day again corrects it. */
export async function saveMeterReading(ctx: Ctx, input: z.output<typeof meterSchema>, today = todayISO()): Promise<void> {
  if (input.date > today) throw new DomainError("FUTURE_DATE", "Choose today or an earlier day.", "date");
  await transaction(async (tx) => {
    const { householdId } = ctx;
    const date = toDbDate(input.date);
    const [before, after, billed] = await Promise.all([
      tx.meterReading.findFirst({ where: { householdId, date: { lt: date } }, orderBy: { date: "desc" } }),
      tx.meterReading.findFirst({ where: { householdId, date: { gt: date } }, orderBy: { date: "asc" } }),
      tx.utilityReading.findFirst({
        where: { householdId, readingDate: { lt: date }, billPayment: { type: "ELECTRICITY", status: { not: "CANCELLED" } } },
        orderBy: [{ readingDate: "desc" }, { createdAt: "desc" }],
      }),
    ]);
    const earlier = [before && { date: toISO(before.date), reading: toPaise(before.reading) }, billed && { date: toISO(billed.readingDate), reading: toPaise(billed.currentReading) }]
      .filter((r) => r !== null)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (earlier && !input.newMeter) {
      if (input.reading < earlier.reading) {
        throw new DomainError("LOWER_READING", `The meter showed ${formatUnits(earlier.reading)} on ${formatDate(earlier.date)}, so this should be higher. If the meter was replaced, tick “This is a new meter”.`, "reading");
      }
      const perDay = (input.reading - earlier.reading) / 100 / Math.max(1, diffDays(earlier.date, input.date));
      if (perDay > MOST_UNITS_A_DAY && !input.allowJump) {
        throw new DomainError("BIG_JUMP", `That is ${formatUnits(input.reading - earlier.reading)} units since ${formatDate(earlier.date)}. Check that every digit is right.`, "reading");
      }
    }
    if (after && !after.newMeter && toPaise(after.reading) < input.reading) {
      throw new DomainError("HIGHER_READING", `The meter showed ${formatUnits(toPaise(after.reading))} on ${formatDate(after.date)}, so an earlier day cannot be higher.`, "reading");
    }
    const data = { reading: fromPaise(input.reading), newMeter: input.newMeter, notedById: ctx.memberId };
    const saved = await tx.meterReading.upsert({
      where: { householdId_date: { householdId, date } },
      update: data,
      create: { ...data, householdId, date },
    });
    await audit(tx, ctx, {
      action: "meter.noted",
      entityType: "MeterReading",
      entityId: saved.id,
      summary: `Noted the electricity meter at ${formatUnits(input.reading)} on ${formatDate(input.date)}`,
    });
  });
}

export async function deleteMeterReading(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const reading = await tx.meterReading.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!reading) throw notFound("That reading");
    await tx.meterReading.delete({ where: { id } });
    await audit(tx, ctx, {
      action: "meter.removed",
      entityType: "MeterReading",
      entityId: id,
      summary: `Removed the meter reading of ${formatUnits(toPaise(reading.reading))} from ${formatDate(reading.date)}`,
    });
  });
}

export const rateSchema = z.object({ rate: zAmount.optional(), fixed: zMoney.optional() });

/** Leaving the rate empty goes back to working it out from the last bill. */
export async function saveElectricityRate(ctx: Ctx, input: z.output<typeof rateSchema>): Promise<void> {
  await transaction(async (tx) => {
    await tx.household.update({
      where: { id: ctx.householdId },
      data: {
        electricityRate: input.rate === undefined ? null : fromPaise(input.rate),
        electricityFixed: input.rate === undefined || !input.fixed ? null : fromPaise(input.fixed),
      },
    });
    await audit(tx, ctx, { action: "electricity.rate", entityType: "Household", entityId: ctx.householdId, summary: "Changed the electricity rate used for estimates" });
  });
}

/** The current bill so far, past bills with their units, and every reading noted. */
export async function getElectricity(ctx: Ctx, today = todayISO()) {
  const { householdId } = ctx;
  const [household, billRows, noted] = await Promise.all([
    db.household.findUniqueOrThrow({ where: { id: householdId }, select: { electricityRate: true, electricityFixed: true } }),
    db.billPayment.findMany({
      where: { householdId, type: "ELECTRICITY", status: { not: "CANCELLED" }, reading: { isNot: null } },
      select: { amount: true, dueDate: true, reading: true },
      orderBy: { reading: { readingDate: "asc" } },
    }),
    db.meterReading.findMany({ where: { householdId }, include: { notedBy: { select: { displayName: true } } }, orderBy: { date: "asc" } }),
  ]);

  const bills = billRows.map((b, i) => {
    const reading = b.reading!;
    const date = toISO(reading.readingDate);
    const previous = billRows[i - 1]?.reading;
    return {
      // A bill added without its own date falls back to the due date, which can still be ahead.
      date: date > today ? today : date,
      dueDate: toISO(b.dueDate),
      reading: toPaise(reading.currentReading),
      units: toPaise(reading.unitsConsumed),
      amount: toPaise(b.amount),
      days: previous ? diffDays(toISO(previous.readingDate), date) : null,
    };
  });
  const lastBill = bills.at(-1);
  const last: BilledUse | null = lastBill ? { units: lastBill.units, amount: lastBill.amount, days: lastBill.days } : null;
  const readings = noted.map((r) => ({ id: r.id, date: toISO(r.date), reading: toPaise(r.reading), newMeter: r.newMeter, by: r.notedBy.displayName }));
  const since = lastBill ? readings.filter((r) => r.date > lastBill.date && (r.newMeter || r.reading >= lastBill.reading)) : readings;
  const points = lastBill ? [{ date: lastBill.date, reading: lastBill.reading }, ...since] : since;
  const rate = household.electricityRate ? toPaise(household.electricityRate) : null;
  const fixed = toPaise(household.electricityFixed);

  const byMonth = new Map<string, number>();
  for (const b of bills) byMonth.set(monthOf(b.date), (byMonth.get(monthOf(b.date)) ?? 0) + b.units / 100);

  return {
    rate,
    fixed,
    estimate: estimateBill({ points, last, rate, fixed }),
    /** True once something has been read since the last bill, so the estimate is about this bill. */
    measured: points.length > 1,
    last: lastBill ?? null,
    readings: readings
      .map((r, i) => {
        const units = unitsSince(readings[i - 1], r);
        return { ...r, units, perDay: units === null ? null : units / diffDays(readings[i - 1].date, r.date) };
      })
      .reverse(),
    bills: [...bills].reverse(),
    monthly: byMonth.size ? Array.from({ length: 12 }, (_, i) => shiftMonth(monthOf(today), i - 11)).filter((m) => m >= [...byMonth.keys()][0]).map((month) => ({ month, amount: byMonth.get(month) ?? 0 })) : [],
    lastNoted: readings.at(-1) ?? null,
  };
}
export type Electricity = Awaited<ReturnType<typeof getElectricity>>;
