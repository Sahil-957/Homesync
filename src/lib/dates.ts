/**
 * Calendar dates travel through the app as "YYYY-MM-DD" strings and months as
 * "YYYY-MM". "Today" is always today in Asia/Kolkata, whatever the server's clock.
 */
export const TIME_ZONE = "Asia/Kolkata";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (n: number) => String(n).padStart(2, "0");

const isoInZone = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayISO(now: Date = new Date()): string {
  return isoInZone.format(now);
}

export function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** For @db.Date columns. */
export function toDbDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function toISO(date: Date): string;
export function toISO(date: Date | null | undefined): string | null;
export function toISO(date: Date | null | undefined): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

/** DD MMM YYYY */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const iso = typeof value === "string" ? value : toISO(value);
  const [y, m, d] = iso.split("-");
  return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** "25 Dec", for dense lists where the year is obvious. */
export function formatDayMonth(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d} ${MONTHS[Number(m) - 1]}`;
}

export function formatDateTime(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${formatDate(todayISO(date))}, ${time}`;
}

export function addDays(iso: string, days: number): string {
  const date = toDbDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toISO(date);
}

/** Adds months, clamping to the month's last day (31 Jan + 1 month = 28 Feb). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, daysInMonth(`${year}-${pad(month)}`)))}`;
}

export function diffDays(from: string, to: string): number {
  return Math.round((toDbDate(to).getTime() - toDbDate(from).getTime()) / 86_400_000);
}

export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

export function isMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthStart(month: string): string {
  return `${month}-01`;
}

export function monthEnd(month: string): string {
  return `${month}-${pad(daysInMonth(month))}`;
}

export function shiftMonth(month: string, by: number): string {
  return monthOf(addMonths(monthStart(month), by));
}

export function formatMonth(month: string): string {
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let m = monthOf(from); m <= monthOf(to); m = shiftMonth(m, 1)) months.push(m);
  return months;
}

/** 1 = Monday … 7 = Sunday */
export function isoWeekday(iso: string): number {
  return ((toDbDate(iso).getUTCDay() + 6) % 7) + 1;
}

export function weekdayName(iso: string): string {
  return WEEKDAYS[isoWeekday(iso) - 1];
}

export function startOfWeek(iso: string): string {
  return addDays(iso, 1 - isoWeekday(iso));
}

export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** "Today", "Yesterday" or "Sat, 12 Dec 2026", for records of the past. */
export function dayLabel(iso: string, today: string): string {
  if (iso === today) return "Today";
  return iso === addDays(today, -1) ? "Yesterday" : `${weekdayName(iso)}, ${formatDate(iso)}`;
}

/** "today", "tomorrow", "in 5 days", "3 days ago" */
export function relativeDay(iso: string, today: string): string {
  const days = diffDays(today, iso);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}
