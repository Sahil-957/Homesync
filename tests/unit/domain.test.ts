import { describe, expect, it } from "vitest";
import { addMonths, formatDate, isoWeekday, startOfWeek, todayISO } from "@/lib/dates";
import { allocate, formatPaise, fromPaise, toPaise } from "@/lib/money";
import { convertMilli, formatQty, toMilli } from "@/lib/units";
import { computeBalances, suggestTransfers } from "@/server/domain/balances";
import { computeRequirements } from "@/server/domain/meals";
import { occurrences } from "@/server/domain/recurrence";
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
  const days = (status: "ABSENT" | "LEAVE" | "HOLIDAY", ...dates: number[]) => dates.map((d) => ({ date: `2026-11-${String(d).padStart(2, "0")}`, status }));

  it("does not deduct absences unless the household chooses to", () => {
    expect(computeSalary({ ...base, rules, attendance: days("ABSENT", 3, 4, 5) })).toMatchObject({ absent: 3, deductionPaise: 0, payablePaise: 600000 });
  });
  it("deducts per day after the allowance", () => {
    const result = computeSalary({ ...base, rules: { ...rules, deductionMode: "PER_DAY", paidLeavesAllowed: 2 }, attendance: days("ABSENT", 3, 4, 5, 6) });
    expect(result).toMatchObject({ deductibleDays: 2, perDayPaise: 20000, deductionPaise: 40000, payablePaise: 560000 });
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
