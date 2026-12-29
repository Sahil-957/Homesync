import { eachDay, isoWeekday, monthEnd, monthStart } from "@/lib/dates";

/** Quantities are in thousandths, prices in paise. */
export type DeliveryTerms = { from: string; quantity: number; unitPrice: number; weekdays: number[] };
export type DeliveryDay = { date: string; usual: number; quantity: number; unitPrice: number };

/** The terms on a day are the latest ones that had started by then. */
export function termsOn(terms: DeliveryTerms[], date: string): DeliveryTerms {
  const sorted = [...terms].sort((a, b) => a.from.localeCompare(b.from));
  return sorted.findLast((t) => t.from <= date) ?? sorted[0];
}

export function usualOn(terms: DeliveryTerms[], date: string): number {
  const { quantity, weekdays } = termsOn(terms, date);
  return weekdays.length === 0 || weekdays.includes(isoWeekday(date)) ? quantity : 0;
}

/** Every day of the month the delivery was running, as it usually comes unless someone marked otherwise. */
export function deliveryDays(input: { month: string; startDate: string; endDate: string | null; terms: DeliveryTerms[]; entries: Map<string, number> }): DeliveryDay[] {
  const first = input.startDate > monthStart(input.month) ? input.startDate : monthStart(input.month);
  const last = input.endDate && input.endDate < monthEnd(input.month) ? input.endDate : monthEnd(input.month);
  return eachDay(first, last).map((date) => {
    const usual = usualOn(input.terms, date);
    return { date, usual, quantity: input.entries.get(date) ?? usual, unitPrice: termsOn(input.terms, date).unitPrice };
  });
}

export function deliveryTotal(days: DeliveryDay[]): { quantity: number; amount: number } {
  const byPrice = new Map<number, number>();
  for (const day of days) byPrice.set(day.unitPrice, (byPrice.get(day.unitPrice) ?? 0) + day.quantity);
  return {
    quantity: [...byPrice.values()].reduce((a, b) => a + b, 0),
    amount: [...byPrice].reduce((sum, [price, quantity]) => sum + Math.round((price * quantity) / 1000), 0),
  };
}

/** Vendors round to a convenient note, so a difference under ₹10 counts as settled. */
export const ROUNDING = 1000;
export function leftToPay(amount: number, paid: number): number {
  const left = amount - paid;
  return paid > 0 && Math.abs(left) < ROUNDING ? 0 : left;
}
