import { ATTENDANCE, type MEAL_TYPES, VISITS } from "@/lib/constants";

export type AttendanceStatus = keyof typeof ATTENDANCE;
export type Visit = keyof typeof VISITS;
/** What is recorded for one day. Null means not marked. */
export type DayMarks = Record<Visit, AttendanceStatus | null>;

export const VISIT_KEYS = Object.keys(VISITS) as Visit[];
/** What gets cooked on which visit. */
export const VISIT_MEALS: Record<Visit, (keyof typeof MEAL_TYPES)[]> = { MORNING: ["BREAKFAST", "LUNCH"], EVENING: ["SNACKS", "DINNER"] };
/** Each visit is worth half a day, in counts and in pay. */
export const DAYS_PER_VISIT = 0.5;

/** "Present", or "Morning present, evening not marked" when the visits differ. */
export function describeDay({ MORNING, EVENING }: DayMarks): string {
  if (MORNING === EVENING) return MORNING ? ATTENDANCE[MORNING] : "Not marked";
  const word = (status: AttendanceStatus | null) => (status ? ATTENDANCE[status].toLowerCase() : "not marked");
  return `Morning ${word(MORNING)}, evening ${word(EVENING)}`;
}

/** 1.5 becomes "1½". */
export function formatDays(count: number): string {
  const whole = Math.floor(count);
  if (whole === count) return String(whole);
  return `${whole || ""}½`;
}
