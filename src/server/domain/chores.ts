import { addDays, addMonths } from "@/lib/dates";
import type { ChoreFrequency } from "@/generated/prisma/enums";

const DAYS: Partial<Record<ChoreFrequency, number>> = { DAILY: 1, WEEKLY: 7, FORTNIGHTLY: 14 };
const MONTHS: Partial<Record<ChoreFrequency, number>> = { MONTHLY: 1, BIMONTHLY: 2, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 };

/**
 * When a chore comes round again. Null for one that happens once.
 * Up to monthly it keeps its own day, however late it was done. Longer ones, such as
 * a water filter, count from the day they were done.
 */
export function nextDueAfter(frequency: ChoreFrequency, wasDue: string, doneOn: string): string | null {
  const days = DAYS[frequency];
  const months = MONTHS[frequency];
  if (days) {
    let next = addDays(wasDue, days);
    while (next <= doneOn) next = addDays(next, days);
    return next;
  }
  if (!months) return null;
  if (months > 1) return addMonths(doneOn, months);
  // Counting from the first date each time keeps the 31st from drifting to the 28th.
  let count = 1;
  while (addMonths(wasDue, count) <= doneOn) count += 1;
  return addMonths(wasDue, count);
}
