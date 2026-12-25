import { addDays, addMonths, monthOf } from "@/lib/dates";

export type Frequency = "WEEKLY" | "MONTHLY" | "BIMONTHLY" | "QUARTERLY" | "HALF_YEARLY" | "YEARLY";

const MONTH_STEP: Record<Exclude<Frequency, "WEEKLY">, number> = {
  MONTHLY: 1,
  BIMONTHLY: 2,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};

export type Occurrence = { dueDate: string; periodKey: string };

/**
 * Every due date from the first one up to `through`.
 *
 * `periodKey` identifies the occurrence. For monthly and longer schedules it is
 * the month, so moving the due day from the 5th to the 7th never bills a month twice.
 */
export function occurrences(input: {
  firstDueDate: string;
  frequency: Frequency;
  endDate?: string | null;
  through: string;
}): Occurrence[] {
  const last = input.endDate && input.endDate < input.through ? input.endDate : input.through;
  const result: Occurrence[] = [];
  // Each date is derived from the first one, so a 31st returns to the 31st after February.
  for (let n = 0; n < 1000; n += 1) {
    const dueDate =
      input.frequency === "WEEKLY"
        ? addDays(input.firstDueDate, n * 7)
        : addMonths(input.firstDueDate, n * MONTH_STEP[input.frequency]);
    if (dueDate > last) break;
    result.push({ dueDate, periodKey: input.frequency === "WEEKLY" ? dueDate : monthOf(dueDate) });
  }
  return result;
}
