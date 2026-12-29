import { diffDays } from "@/lib/dates";

/** Readings and units are in hundredths, money in paise. */
export type MeterPoint = { date: string; reading: number; newMeter?: boolean };
export type BilledUse = { units: number; amount: number; days: number | null };

/** Units used between one reading and the next. Null where the meter was replaced or the numbers cannot be compared. */
export function unitsSince(previous: MeterPoint | undefined, point: MeterPoint): number | null {
  if (!previous || point.newMeter || point.reading < previous.reading) return null;
  return point.reading - previous.reading;
}

const USUAL_CYCLE = 30;

/**
 * Where the current bill stands. `points` starts with the reading on the last bill,
 * or the first one ever noted, and continues with everything noted since, oldest first.
 */
export function estimateBill({ points, last, rate, fixed }: { points: MeterPoint[]; last: BilledUse | null; rate: number | null; fixed: number }) {
  const first = points[0];
  if (!first) return null;
  const latest = points[points.length - 1];
  const units = points.slice(1).reduce((sum, point, i) => sum + (unitsSince(points[i], point) ?? 0), 0);
  const days = diffDays(first.date, latest.date);
  const cycleDays = last?.days && last.days >= 20 && last.days <= 100 ? last.days : USUAL_CYCLE;
  // Until a day has passed there is no average, so the last bill stands in for it.
  const perDay = days > 0 ? units / days : last && last.units > 0 ? last.units / cycleDays : null;
  const projectedUnits = perDay === null ? null : Math.round(units + perDay * Math.max(0, cycleDays - days));
  // The last bill already includes its fixed charges and slabs, so its own average needs nothing added.
  const paisePerUnit = rate ?? (last && last.units > 0 ? (last.amount / last.units) * 100 : null);
  const cost = (hundredths: number) => (paisePerUnit === null ? null : Math.round((hundredths * paisePerUnit) / 100) + (rate === null ? 0 : fixed));
  return {
    since: first.date,
    latest,
    units,
    days,
    perDay,
    cycleDays,
    paisePerUnit,
    projectedUnits,
    projectedAmount: projectedUnits === null ? null : cost(projectedUnits),
    amountSoFar: units > 0 ? cost(units) : null,
  };
}
export type BillEstimate = NonNullable<ReturnType<typeof estimateBill>>;
