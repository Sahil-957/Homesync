import { describe, expect, it } from "vitest";
import { addMonths, formatDate, isoWeekday, startOfWeek, todayISO } from "@/lib/dates";
import { allocate, formatPaise, fromPaise, toPaise } from "@/lib/money";
import { convertMilli, formatQty, toMilli } from "@/lib/units";
import { nextDueAfter } from "@/server/domain/chores";
import { deliveryDays, deliveryTotal, leftToPay } from "@/server/domain/delivery";
import { estimateBill, unitsSince } from "@/server/domain/electricity";
import { hasWhatsApp, isPhone, whatsAppHref } from "@/lib/phone";
import { visitMessage } from "@/lib/visit-message";
import { rupeesInWords } from "@/lib/words";
import { computeBalances, suggestTransfers } from "@/server/domain/balances";
import { computeRequirements } from "@/server/domain/meals";
import { occurrences } from "@/server/domain/recurrence";
import { describeDay, formatDays } from "@/lib/attendance";
import { computeSalary, type SalaryRules } from "@/server/domain/salary";
import { computeSplits } from "@/server/domain/splits";

const A = "member-a";
const B = "member-b";
const C = "member-c";

describe("money", () => {
  it("converts without floating-point error", () => {
    expect(toPaise("0.29")).toBe(29);
    expect(toPaise(1.005)).toBe(101);
    expect(toPaise("4.35")).toBe(435);
    expect(fromPaise(123456)).toBe("1234.56");
  });
  it("formats rupees with Indian grouping", () => {
    expect(formatPaise(12450000)).toBe("₹1,24,500");
    expect(formatPaise(9950)).toBe("₹99.50");
  });
  it("allocates every paisa", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    for (let total = 1; total < 500; total += 7) {
      expect(allocate(total, [3, 5, 11]).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});

describe("expense splitting", () => {
  const amounts = (lines: { amountPaise: number }[]) => lines.map((l) => l.amountPaise);

  it("splits equally", () => {
    expect(amounts(computeSplits(200000, { scope: "SHARED", type: "EQUAL", memberIds: [A, B] }))).toEqual([100000, 100000]);
  });
  it("gives the odd paisa to someone instead of losing it", () => {
    expect(amounts(computeSplits(101, { scope: "SHARED", type: "EQUAL", memberIds: [A, B] }))).toEqual([51, 50]);
  });
  it("splits by percentage", () => {
    const lines = computeSplits(99999, { scope: "SHARED", type: "PERCENTAGE", shares: [{ memberId: A, basisPoints: 3333 }, { memberId: B, basisPoints: 6667 }] });
    expect(amounts(lines).reduce((a, b) => a + b, 0)).toBe(99999);
    expect(lines[0]).toMatchObject({ amountPaise: 33330, percentage: "33.33" });
  });
  it("rejects percentages that do not reach 100", () => {
    expect(() => computeSplits(1000, { scope: "SHARED", type: "PERCENTAGE", shares: [{ memberId: A, basisPoints: 5000 }, { memberId: B, basisPoints: 4000 }] })).toThrow(/100%/);
  });
  it("accepts custom amounts only when they match the total", () => {
    const shares = [{ memberId: A, amountPaise: 700 }, { memberId: B, amountPaise: 300 }];
    expect(amounts(computeSplits(1000, { scope: "SHARED", type: "CUSTOM", shares }))).toEqual([700, 300]);
    expect(() => computeSplits(1001, { scope: "SHARED", type: "CUSTOM", shares })).toThrow(/add up/);
  });
  it("assigns an individual expense to its owner", () => {
    expect(computeSplits(500, { scope: "INDIVIDUAL", ownerId: B })).toEqual([{ memberId: B, amountPaise: 500, percentage: null }]);
  });
  it("rejects repeated members and empty amounts", () => {
    expect(() => computeSplits(500, { scope: "SHARED", type: "EQUAL", memberIds: [A, A] })).toThrow(/once/);
    expect(() => computeSplits(0, { scope: "SHARED", type: "EQUAL", memberIds: [A] })).toThrow(/greater than zero/);
  });
});

describe("balances", () => {
  const balances = (paid: [string, number][], shares: [string, number][], sent: [string, number][] = [], received: [string, number][] = [], ids = [A, B]) =>
    computeBalances({ memberIds: ids, paid: new Map(paid), shares: new Map(shares), sent: new Map(sent), received: new Map(received) });

  it("nets expenses in both directions", () => {
    // A pays ₹2,000 and B pays ₹1,500, both split equally.
    const result = balances([[A, 200000], [B, 150000]], [[A, 175000], [B, 175000]]);
    expect(suggestTransfers(result)).toEqual([{ fromId: B, toId: A, amount: 25000 }]);
  });
  it("clears after a settlement without changing what was spent", () => {
    const result = balances([[A, 200000]], [[A, 100000], [B, 100000]], [[B, 100000]], [[A, 100000]]);
    expect(suggestTransfers(result)).toEqual([]);
    expect(result.map((r) => r.paid)).toEqual([200000, 0]);
  });
  it("settles three people with at most two payments", () => {
    const result = balances([[A, 90000]], [[A, 30000], [B, 30000], [C, 30000]], [], [], [A, B, C]);
    expect(suggestTransfers(result)).toEqual([
      { fromId: B, toId: A, amount: 30000 },
      { fromId: C, toId: A, amount: 30000 },
    ]);
  });
});

describe("dates and recurrence", () => {
  it("uses the Asia/Kolkata day", () => {
    expect(todayISO(new Date("2026-12-31T18:29:59Z"))).toBe("2026-12-31");
    expect(todayISO(new Date("2026-12-31T18:30:00Z"))).toBe("2027-01-01");
  });
  it("formats and shifts dates", () => {
    expect(formatDate("2026-12-05")).toBe("05 Dec 2026");
    expect(addMonths("2026-12-31", 2)).toBe("2027-02-28");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(isoWeekday("2026-12-25")).toBe(5);
    expect(startOfWeek("2026-12-27")).toBe("2026-12-21");
  });
  it("returns to the 31st after a short month", () => {
    const dates = occurrences({ firstDueDate: "2026-12-31", frequency: "MONTHLY", through: "2027-04-01" }).map((o) => o.dueDate);
    expect(dates).toEqual(["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
  });
  it("keeps the same key when the due day moves within a month", () => {
    const keys = (day: string) => occurrences({ firstDueDate: `2026-10-${day}`, frequency: "MONTHLY", through: "2026-12-31" }).map((o) => o.periodKey);
    expect(keys("05")).toEqual(keys("20"));
  });
  it("respects the end date and longer cycles", () => {
    expect(occurrences({ firstDueDate: "2026-01-10", frequency: "QUARTERLY", endDate: "2026-08-01", through: "2026-12-31" }).map((o) => o.dueDate)).toEqual(["2026-01-10", "2026-04-10", "2026-07-10"]);
    expect(occurrences({ firstDueDate: "2026-12-01", frequency: "WEEKLY", through: "2026-12-16" })).toHaveLength(3);
  });
});

describe("maid salary", () => {
  const rules: SalaryRules = { deductionMode: "NONE", perDayBasis: "CALENDAR_DAYS", paidLeavesAllowed: 0, deductLeaves: false, weeklyOffDays: [] };
  const base = { month: "2026-11", monthlySalaryPaise: 600000, joiningDate: "2026-01-01", today: "2026-12-05" };
  type Status = "PRESENT" | "ABSENT" | "LEAVE" | "HOLIDAY";
  const visit = (status: Status, ...dates: number[]) => dates.map((d) => ({ date: `2026-11-${String(d).padStart(2, "0")}`, status }));
  /** Both visits. */
  const days = (status: Status, ...dates: number[]) => [...visit(status, ...dates), ...visit(status, ...dates)];

  it("does not deduct absences unless the household chooses to", () => {
    expect(computeSalary({ ...base, rules, attendance: days("ABSENT", 3, 4, 5) })).toMatchObject({ absent: 3, deductionPaise: 0, payablePaise: 600000 });
  });
  it("deducts per day after the allowance", () => {
    const result = computeSalary({ ...base, rules: { ...rules, deductionMode: "PER_DAY", paidLeavesAllowed: 2 }, attendance: days("ABSENT", 3, 4, 5, 6) });
    expect(result).toMatchObject({ deductibleDays: 2, perDayPaise: 20000, deductionPaise: 40000, payablePaise: 560000 });
  });
  it("counts one missed visit as half a day", () => {
    const attendance = [...visit("PRESENT", 3, 4, 5), ...visit("ABSENT", 3, 4, 5), ...days("PRESENT", 6)];
    const perDay = { ...rules, deductionMode: "PER_DAY" as const };
    expect(computeSalary({ ...base, rules: perDay, attendance })).toMatchObject({ present: 2.5, absent: 1.5, deductibleDays: 1.5, deductionPaise: 30000, payablePaise: 570000 });
    expect(computeSalary({ ...base, rules: { ...perDay, paidLeavesAllowed: 1 }, attendance })).toMatchObject({ deductibleDays: 0.5, deductionPaise: 10000 });
  });
  it("counts unmarked visits, but not this evening’s once the morning is marked", () => {
    const at = (day: number, attendance: ReturnType<typeof days>) => computeSalary({ ...base, rules, attendance, today: `2026-11-0${day}` }).unmarked;
    expect(at(2, days("PRESENT", 1))).toBe(1);
    expect(at(2, [...days("PRESENT", 1), ...visit("PRESENT", 2)])).toBe(0);
    expect(at(3, [...days("PRESENT", 1, 3), ...visit("PRESENT", 2)])).toBe(0.5);
  });
  it("describes days and half days in words", () => {
    expect([0, 0.5, 1, 26.5].map(formatDays)).toEqual(["0", "½", "1", "26½"]);
    expect(describeDay({ MORNING: "LEAVE", EVENING: "LEAVE" })).toBe("Leave");
    expect(describeDay({ MORNING: "PRESENT", EVENING: null })).toBe("Morning present, evening not marked");
  });
  it("counts leave only when configured, and never holidays", () => {
    const attendance = [...days("LEAVE", 3, 4), ...days("HOLIDAY", 5)];
    const perDay = { ...rules, deductionMode: "PER_DAY" as const };
    expect(computeSalary({ ...base, rules: perDay, attendance }).deductibleDays).toBe(0);
    expect(computeSalary({ ...base, rules: { ...perDay, deductLeaves: true }, attendance }).deductibleDays).toBe(2);
  });
  it("supports a fixed 26-day basis and weekly offs", () => {
    const perDay = { ...rules, deductionMode: "PER_DAY" as const, perDayBasis: "FIXED_26" as const, weeklyOffDays: [7] };
    // 1 November 2026 is a Sunday, so only the Monday counts.
    expect(computeSalary({ ...base, rules: perDay, attendance: days("ABSENT", 1, 2) })).toMatchObject({ absent: 1, deductionPaise: 23077 });
  });
  it("prorates the joining month and applies adjustments", () => {
    const result = computeSalary({ ...base, joiningDate: "2026-11-16", rules, attendance: [], adjustmentPaise: 50000 });
    expect(result).toMatchObject({ employedDays: 15, basePaise: 300000, payablePaise: 350000 });
  });
});

describe("units and meal requirements", () => {
  it("converts compatible units exactly", () => {
    expect(convertMilli(toMilli(750), "G", "KG")).toBe(750);
    expect(convertMilli(toMilli(2), "DOZEN", "PCS")).toBe(24000);
    expect(formatQty(1500, "KG")).toBe("1.5 kg");
    expect(() => convertMilli(1000, "KG", "L")).toThrow();
  });
  it("adds up ingredients across meals and finds shortages", () => {
    const result = computeRequirements(
      [
        { itemId: "rice", quantityMilli: toMilli(400), unit: "G" },
        { itemId: "rice", quantityMilli: toMilli("0.3"), unit: "KG" },
        { itemId: "dal", quantityMilli: toMilli(200), unit: "G" },
      ],
      [
        { itemId: "rice", name: "Rice", unit: "KG", stockMilli: 500 },
        { itemId: "dal", name: "Toor dal", unit: "KG", stockMilli: 1000 },
      ],
    );
    expect(result).toEqual([
      expect.objectContaining({ itemId: "rice", requiredMilli: 700, missingMilli: 200 }),
      expect.objectContaining({ itemId: "dal", requiredMilli: 200, missingMilli: 0 }),
    ]);
  });
});

describe("electricity estimate", () => {
  const last = { units: 15000, amount: 120000, days: 30 };
  it("projects this bill from what was used so far and the last bill’s average rate", () => {
    const e = estimateBill({ points: [{ date: "2026-12-01", reading: 100000 }, { date: "2026-12-06", reading: 102000 }, { date: "2026-12-11", reading: 106000 }], last, rate: null, fixed: 0 })!;
    expect(e).toMatchObject({ units: 6000, days: 10, cycleDays: 30, projectedUnits: 18000, projectedAmount: 144000, amountSoFar: 48000 });
  });
  it("uses the household’s own rate and fixed charge", () => {
    const e = estimateBill({ points: [{ date: "2026-12-01", reading: 0 }, { date: "2026-12-16", reading: 10000 }], last, rate: 700, fixed: 5000 })!;
    expect(e).toMatchObject({ projectedUnits: 20000, projectedAmount: 145000 });
  });
  it("expects the last bill again until there is something to go by", () => {
    expect(estimateBill({ points: [{ date: "2026-12-01", reading: 100000 }], last, rate: null, fixed: 0 })).toMatchObject({ units: 0, projectedUnits: 15000, projectedAmount: 120000, amountSoFar: null });
    expect(estimateBill({ points: [{ date: "2026-12-01", reading: 5 }], last: null, rate: null, fixed: 0 })).toMatchObject({ projectedUnits: null, projectedAmount: null });
    expect(estimateBill({ points: [], last: null, rate: null, fixed: 0 })).toBeNull();
  });
  it("does not count a meter being replaced as use", () => {
    expect(unitsSince({ date: "2026-12-01", reading: 900000 }, { date: "2026-12-02", reading: 100, newMeter: true })).toBeNull();
    const e = estimateBill({ points: [{ date: "2026-12-01", reading: 900000 }, { date: "2026-12-05", reading: 902000 }, { date: "2026-12-06", reading: 0, newMeter: true }, { date: "2026-12-11", reading: 4000 }], last, rate: null, fixed: 0 })!;
    expect(e.units).toBe(6000);
  });
});

describe("deliveries", () => {
  const terms = [
    { from: "2026-11-01", quantity: 1000, unitPrice: 6200, weekdays: [] },
    { from: "2026-12-11", quantity: 1500, unitPrice: 6400, weekdays: [] },
  ];
  const month = (extra: Partial<Parameters<typeof deliveryDays>[0]> = {}) => deliveryDays({ month: "2026-12", startDate: "2026-11-01", endDate: null, terms, entries: new Map(), ...extra });
  it("charges each day at the price and quantity of that day", () => {
    // 10 days of 1 litre at ₹62, then 21 days of 1.5 litres at ₹64.
    expect(deliveryTotal(month())).toEqual({ quantity: 41500, amount: 62000 + 201600 });
    expect(deliveryTotal(month({ entries: new Map([["2026-12-01", 0], ["2026-12-12", 3000]]) })).amount).toBe(62000 - 6200 + 201600 + 9600);
  });
  it("counts only the days it was running, on the weekdays it comes", () => {
    expect(month({ startDate: "2026-12-30" })).toHaveLength(2);
    expect(month({ endDate: "2026-12-05" })).toHaveLength(5);
    expect(month({ endDate: "2026-11-20" })).toEqual([]);
    const weekend = month({ terms: [{ from: "2026-12-01", quantity: 1000, unitPrice: 800, weekdays: [6, 7] }] });
    expect(weekend.filter((d) => d.quantity > 0).map((d) => d.date.slice(8))).toEqual(["05", "06", "12", "13", "19", "20", "26", "27"]);
  });
  it("treats a few rupees of rounding as settled, but never an unpaid bill", () => {
    expect([leftToPay(184700, 185000), leftToPay(184700, 184000), leftToPay(184700, 180000), leftToPay(800, 0)]).toEqual([0, 0, 4700, 800]);
  });
});

describe("chores", () => {
  it("keeps its weekday or date, however late it was done", () => {
    expect(nextDueAfter("DAILY", "2026-12-01", "2026-12-01")).toBe("2026-12-02");
    expect(nextDueAfter("DAILY", "2026-12-01", "2026-12-05")).toBe("2026-12-06");
    expect(nextDueAfter("WEEKLY", "2026-12-05", "2026-12-07")).toBe("2026-12-12");
    expect(nextDueAfter("WEEKLY", "2026-12-05", "2026-12-03")).toBe("2026-12-12");
    expect(nextDueAfter("MONTHLY", "2027-01-31", "2027-03-02")).toBe("2027-03-31");
  });
  it("counts long gaps from the day it was done, and drops one-off chores", () => {
    expect(nextDueAfter("HALF_YEARLY", "2026-06-01", "2026-07-10")).toBe("2027-01-10");
    expect(nextDueAfter("ONCE", "2026-12-01", "2026-12-01")).toBeNull();
  });
});

describe("phone links and words", () => {
  it("accepts numbers the way people type them", () => {
    expect(["98765 43210", "+91 98765-43210", "022 2345 6789", "1912"].map(isPhone)).toEqual([true, true, true, true]);
    expect([null, "", "call me", "98765 43210 ext"].some(isPhone)).toBe(false);
  });
  it("opens WhatsApp with the country code and the message", () => {
    expect(whatsAppHref("098765 43210", "Hi & bye")).toBe("https://wa.me/919876543210?text=Hi%20%26%20bye");
    expect(whatsAppHref("+44 20 7946 0958")).toBe("https://wa.me/442079460958");
    expect(whatsAppHref(null, "Hi")).toBe("https://wa.me/?text=Hi");
    expect([hasWhatsApp("98765 43210"), hasWhatsApp("1912"), hasWhatsApp(null)]).toEqual([true, false, false]);
  });
  it("writes rupees in words the Indian way", () => {
    expect(rupeesInWords(3200000)).toBe("Rupees thirty-two thousand only");
    expect(rupeesInWords(12345678950)).toBe("Rupees twelve crore thirty-four lakh fifty-six thousand seven hundred eighty-nine and fifty paise only");
    expect(rupeesInWords(1100)).toBe("Rupees eleven only");
  });
  it("puts the cooking and the jobs into one message", () => {
    const meals = [{ mealType: "LUNCH" as const, specialInstructions: "Less oil", dishes: [{ name: "Dal", instructions: "no garlic" }, { name: "Rice", instructions: null }] }];
    expect(visitMessage({ name: "Sunita", date: "2026-12-29", visit: "MORNING", meals, jobs: ["Wash dishes"] })).toBe(
      "Hello Sunita, for Tue 29 Dec 2026 morning:\n\nTo cook\n• Lunch: Dal (no garlic), Rice. Note: Less oil\n\nAlso\n• Wash dishes",
    );
  });
});
