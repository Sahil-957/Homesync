import { Decimal } from "decimal.js";
import { daysInMonth, eachDay, isoWeekday, monthEnd, monthStart } from "@/lib/dates";

export type SalaryRules = {
  deductionMode: "NONE" | "PER_DAY";
  perDayBasis: "CALENDAR_DAYS" | "WORKING_DAYS" | "FIXED_30" | "FIXED_26";
  paidLeavesAllowed: number;
  deductLeaves: boolean;
  weeklyOffDays: number[];
};

export type SalaryBreakdown = {
  daysInMonth: number;
  employedDays: number;
  workingDays: number;
  present: number;
  absent: number;
  leave: number;
  holiday: number;
  /** Working days up to today with nothing recorded. They are never deducted. */
  unmarked: number;
  basePaise: number;
  perDayPaise: number;
  deductibleDays: number;
  deductionPaise: number;
  adjustmentPaise: number;
  payablePaise: number;
};

const round = (value: Decimal) => value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();

/**
 * Salary payable for one month.
 *  - The base is prorated only for a month the person joined or left part-way through.
 *  - Absences reduce pay only when the household has switched deductions on.
 *  - Holidays, weekly offs and unmarked days are never deducted.
 */
export function computeSalary(input: {
  month: string;
  monthlySalaryPaise: number;
  joiningDate: string;
  leavingDate?: string | null;
  rules: SalaryRules;
  attendance: { date: string; status: "PRESENT" | "ABSENT" | "LEAVE" | "HOLIDAY" }[];
  adjustmentPaise?: number;
  today: string;
}): SalaryBreakdown {
  const { month, rules } = input;
  const total = daysInMonth(month);
  const from = input.joiningDate > monthStart(month) ? input.joiningDate : monthStart(month);
  const to = input.leavingDate && input.leavingDate < monthEnd(month) ? input.leavingDate : monthEnd(month);
  const employed = from <= to ? eachDay(from, to) : [];
  const isWorkingDay = (iso: string) => !rules.weeklyOffDays.includes(isoWeekday(iso));
  const working = employed.filter(isWorkingDay);

  const byDate = new Map(input.attendance.map((a) => [a.date, a.status]));
  const count = (days: string[], status: string) => days.filter((day) => byDate.get(day) === status).length;
  const absent = count(working, "ABSENT");
  const leave = count(working, "LEAVE");

  const salary = new Decimal(input.monthlySalaryPaise);
  const basePaise = round(salary.times(employed.length).dividedBy(total));

  const allWorkingDays = eachDay(monthStart(month), monthEnd(month)).filter(isWorkingDay).length;
  const divisor = {
    CALENDAR_DAYS: total,
    WORKING_DAYS: Math.max(allWorkingDays, 1),
    FIXED_30: 30,
    FIXED_26: 26,
  }[rules.perDayBasis];

  const daysOff = absent + (rules.deductLeaves ? leave : 0);
  const deductibleDays =
    rules.deductionMode === "PER_DAY" ? Math.max(0, daysOff - rules.paidLeavesAllowed) : 0;
  const deductionPaise = Math.min(basePaise, round(salary.times(deductibleDays).dividedBy(divisor)));
  const adjustmentPaise = input.adjustmentPaise ?? 0;

  return {
    daysInMonth: total,
    employedDays: employed.length,
    workingDays: working.length,
    present: count(employed, "PRESENT"),
    absent,
    leave,
    holiday: count(employed, "HOLIDAY"),
    unmarked: working.filter((day) => day <= input.today && !byDate.has(day)).length,
    basePaise,
    perDayPaise: round(salary.dividedBy(divisor)),
    deductibleDays,
    deductionPaise,
    adjustmentPaise,
    payablePaise: Math.max(0, basePaise - deductionPaise + adjustmentPaise),
  };
}
