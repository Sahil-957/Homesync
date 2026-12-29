import "server-only";
import { DAYS_PER_VISIT } from "@/lib/attendance";
import { ATTENDANCE, BILL_TYPES, EXPENSE_SOURCES, MOVEMENT_TYPES, PAYMENT_METHODS } from "@/lib/constants";
import { formatDate, monthEnd, monthOf, monthsBetween, monthStart, todayISO, toDbDate, toISO } from "@/lib/dates";
import { fromPaise, toPaise } from "@/lib/money";
import { fromMilli, milliToInput, toMilli, unitLabel, type UnitCode } from "@/lib/units";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import { getBudgetStatus } from "@/server/services/budgets";
import { deliveryHistory } from "@/server/services/deliveries";
import { getPriceOverview } from "@/server/services/purchases";

export type Range = { from: string; to: string };

const between = ({ from, to }: Range) => ({ gte: toDbDate(from), lte: toDbDate(to) });
const addTo = <K>(map: Map<K, number>, key: K, value: number) => map.set(key, (map.get(key) ?? 0) + value);
const total = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

/** Household totals count shared expenses only. Personal ones are reported separately. */
export async function financialReport(ctx: Ctx, range: Range) {
  const [rows, members] = await Promise.all([
    db.expense.findMany({
      where: { householdId: ctx.householdId, voidedAt: null, expenseDate: between(range) },
      select: {
        amount: true,
        expenseDate: true,
        paidById: true,
        scope: true,
        category: { select: { name: true, systemKey: true } },
        splits: { select: { memberId: true, amount: true } },
      },
    }),
    db.householdMember.findMany({
      where: { householdId: ctx.householdId },
      select: { id: true, displayName: true },
      orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const shared = rows.filter((r) => r.scope === "SHARED");
  const months = monthsBetween(range.from, range.to);
  const byMonth = new Map<string, number>();
  const byMonthMember = new Map<string, number>();
  const byCategory = new Map<string, number>();
  const paid = new Map<string, number>();
  const share = new Map<string, number>();
  for (const row of shared) {
    const month = monthOf(toISO(row.expenseDate));
    const amount = toPaise(row.amount);
    addTo(byMonth, month, amount);
    addTo(byMonthMember, `${month}:${row.paidById}`, amount);
    addTo(byCategory, row.category.name, amount);
    addTo(paid, row.paidById, amount);
    for (const split of row.splits) addTo(share, split.memberId, toPaise(split.amount));
  }
  const budgets = await Promise.all(months.slice(-12).map((m) => getBudgetStatus(ctx, m)));
  return {
    total: total(byMonth.values()),
    personal: total(rows.filter((r) => r.scope === "INDIVIDUAL").map((r) => toPaise(r.amount))),
    count: shared.length,
    members: members.map((m) => ({ id: m.id, name: m.displayName, paid: paid.get(m.id) ?? 0, share: share.get(m.id) ?? 0 })),
    months: months.map((month) => ({
      month,
      total: byMonth.get(month) ?? 0,
      paid: Object.fromEntries(members.map((m) => [m.id, byMonthMember.get(`${month}:${m.id}`) ?? 0])),
    })),
    categories: [...byCategory].map(([name, amount]) => ({ key: rows.find((r) => r.category.name === name)?.category.systemKey ?? null, name, amount })).sort((a, b) => b.amount - a.amount),
    budgets: months.slice(-12).map((month, i) => ({ month, budget: budgets[i].overall.budget, actual: budgets[i].overall.spent })),
    categoryBudgets: (budgets.at(-1)?.categories ?? []).filter((c) => c.budget > 0),
    latestMonth: months.at(-1) ?? monthOf(range.to),
  };
}

export async function groceryReport(ctx: Ctx, range: Range) {
  const [purchases, movements, prices] = await Promise.all([
    db.groceryPurchase.findMany({
      where: { householdId: ctx.householdId, voidedAt: null, purchaseDate: between(range) },
      include: { items: { include: { item: { select: { name: true, unit: true, category: { select: { isSupply: true } } } } } } },
    }),
    db.inventoryMovement.findMany({
      where: {
        householdId: ctx.householdId,
        type: { in: ["CONSUMPTION", "MEAL_CONSUMPTION", "WASTAGE"] },
        // Movement times are instants, so shift the day boundaries to Asia/Kolkata.
        createdAt: { gte: new Date(`${range.from}T00:00:00+05:30`), lte: new Date(`${range.to}T23:59:59.999+05:30`) },
      },
      include: { item: { select: { name: true, unit: true } } },
    }),
    getPriceOverview(ctx),
  ]);

  const monthly = new Map<string, number>();
  const stores = new Map<string, { purchases: number; amount: number }>();
  const products = new Map<string, { name: string; unit: UnitCode; times: number; quantity: number; amount: number }>();
  for (const p of purchases) {
    const amount = toPaise(p.totalAmount);
    addTo(monthly, monthOf(toISO(p.purchaseDate)), amount);
    const store = stores.get(p.storeName) ?? { purchases: 0, amount: 0 };
    stores.set(p.storeName, { purchases: store.purchases + 1, amount: store.amount + amount });
    for (const line of p.items) {
      const product = products.get(line.itemId) ?? { name: line.item.name, unit: line.item.unit as UnitCode, times: 0, quantity: 0, amount: 0 };
      product.times += 1;
      product.quantity += toMilli(line.stockQuantity);
      product.amount += toPaise(line.totalPrice);
      products.set(line.itemId, product);
    }
  }
  const usage = new Map<string, { name: string; unit: UnitCode; used: number; wasted: number }>();
  for (const m of movements) {
    const entry = usage.get(m.itemId) ?? { name: m.item.name, unit: m.item.unit as UnitCode, used: 0, wasted: 0 };
    if (m.type === "WASTAGE") entry.wasted -= toMilli(m.quantityDelta);
    else entry.used -= toMilli(m.quantityDelta);
    usage.set(m.itemId, entry);
  }
  return {
    total: total(monthly.values()),
    purchases: purchases.length,
    months: monthsBetween(range.from, range.to).map((month) => ({ month, amount: monthly.get(month) ?? 0 })),
    stores: [...stores].map(([name, s]) => ({ name, ...s })).sort((a, b) => b.amount - a.amount),
    products: [...products.values()].sort((a, b) => b.times - a.times || b.amount - a.amount).slice(0, 20),
    usage: [...usage.values()].filter((u) => u.used > 0 || u.wasted > 0).sort((a, b) => a.name.localeCompare(b.name)),
    priceChanges: prices.filter((p) => p.change).sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!)).slice(0, 10),
  };
}

export async function utilityReport(ctx: Ctx, range: Range) {
  const bills = await db.billPayment.findMany({
    where: { householdId: ctx.householdId, status: { not: "CANCELLED" }, dueDate: between(range) },
    include: { reading: true, paidBy: { select: { displayName: true } } },
    orderBy: { dueDate: "asc" },
  });
  const rows = bills.map((b) => ({
    id: b.id,
    type: b.type,
    title: b.title,
    dueDate: toISO(b.dueDate),
    month: monthOf(toISO(b.dueDate)),
    amount: toPaise(b.amount),
    paid: b.status === "PAID",
    paidDate: toISO(b.paidDate),
    paidBy: b.paidBy?.displayName ?? null,
    late: Boolean(b.paidDate && b.paidDate > b.dueDate),
    units: b.reading ? toPaise(b.reading.unitsConsumed) / 100 : null,
  }));
  const paidRows = rows.filter((r) => r.paid);
  const months = monthsBetween(range.from, range.to);
  const electricity = rows.filter((r) => r.type === "ELECTRICITY" && (r.paid || r.units !== null));
  const byType = new Map<string, number>();
  for (const r of paidRows) addTo(byType, r.type, r.amount);
  return {
    total: total(paidRows.map((r) => r.amount)),
    byType: [...byType].map(([type, amount]) => ({ type: type as keyof typeof BILL_TYPES, amount })).sort((a, b) => b.amount - a.amount),
    electricity: months.map((month) => {
      const inMonth = electricity.filter((r) => r.month === month);
      return {
        month,
        units: Math.round(total(inMonth.map((r) => r.units ?? 0)) * 100) / 100,
        amount: total(inMonth.map((r) => r.amount)),
      };
    }),
    rent: rows.filter((r) => r.type === "RENT").reverse(),
    payments: paidRows.sort((a, b) => b.paidDate!.localeCompare(a.paidDate!)),
  };
}

export async function householdReport(ctx: Ctx, range: Range) {
  const [attendance, payments, costs, supplies] = await Promise.all([
    db.staffAttendance.findMany({
      where: { householdId: ctx.householdId, date: between(range) },
      include: { staff: { select: { name: true } } },
    }),
    db.staffPayment.findMany({
      where: { householdId: ctx.householdId, voidedAt: null, paidOn: between(range) },
      include: { staff: { select: { name: true } }, period: { select: { month: true } }, paidBy: { select: { displayName: true } } },
      orderBy: { paidOn: "desc" },
    }),
    db.maintenanceExpense.findMany({
      where: { householdId: ctx.householdId, voidedAt: null, paidOn: between(range) },
      include: { task: { select: { title: true, category: true } } },
      orderBy: { paidOn: "desc" },
    }),
    db.groceryPurchaseItem.findMany({
      where: {
        item: { category: { isSupply: true } },
        purchase: { householdId: ctx.householdId, voidedAt: null, purchaseDate: between(range) },
      },
      select: { totalPrice: true, purchase: { select: { purchaseDate: true } } },
    }),
  ]);
  const months = monthsBetween(range.from, range.to);
  type Row = { staff: string; month: string; PRESENT: number; ABSENT: number; LEAVE: number; HOLIDAY: number };
  const attendanceRows = new Map<string, Row>();
  for (const a of attendance) {
    const month = monthOf(toISO(a.date));
    const key = `${month}:${a.staffId}`;
    const row = attendanceRows.get(key) ?? { staff: a.staff.name, month, PRESENT: 0, ABSENT: 0, LEAVE: 0, HOLIDAY: 0 };
    row[a.status] += DAYS_PER_VISIT;
    attendanceRows.set(key, row);
  }
  const maintenance = new Map<string, number>();
  for (const c of costs) addTo(maintenance, monthOf(toISO(c.paidOn)), toPaise(c.amount));
  const supply = new Map<string, number>();
  for (const s of supplies) addTo(supply, monthOf(toISO(s.purchase.purchaseDate)), toPaise(s.totalPrice));
  return {
    attendance: [...attendanceRows.values()].sort((a, b) => b.month.localeCompare(a.month) || a.staff.localeCompare(b.staff)),
    salaries: payments.map((p) => ({
      id: p.id,
      staff: p.staff.name,
      month: monthOf(toISO(p.period.month)),
      date: toISO(p.paidOn),
      amount: toPaise(p.amount),
      by: p.paidBy.displayName,
    })),
    maintenance: costs.map((c) => ({ id: c.id, title: c.task.title, category: c.task.category, date: toISO(c.paidOn), amount: toPaise(c.amount) })),
    months: months.map((month) => ({ month, maintenance: maintenance.get(month) ?? 0, supplies: supply.get(month) ?? 0 })),
    salaryTotal: total(payments.map((p) => toPaise(p.amount))),
    maintenanceTotal: total(maintenance.values()),
    suppliesTotal: total(supply.values()),
  };
}

// ── CSV export ──

export const EXPORTS = {
  expenses: "Expenses",
  settlements: "Settlements",
  purchases: "Purchased products",
  bills: "Bills and rent",
  meter: "Electricity meter",
  attendance: "Maid attendance",
  salaries: "Maid salary payments",
  deliveries: "Deliveries",
  chores: "Chores done",
  maintenance: "Maintenance costs",
  stock: "Stock movements",
} as const;
export type ExportName = keyof typeof EXPORTS;

type Cell = string | number | null | undefined;

/** Quotes cells, and defuses text a spreadsheet would otherwise run as a formula. */
export function toCsv(rows: Cell[][]): string {
  const cell = (value: Cell) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  // The byte-order mark makes Excel read the file as UTF-8.
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

export async function exportRows(ctx: Ctx, name: ExportName, range: Range): Promise<Cell[][]> {
  const { householdId } = ctx;
  const dates = between(range);
  switch (name) {
    case "expenses": {
      const [rows, members] = await Promise.all([
        db.expense.findMany({
          where: { householdId, voidedAt: null, expenseDate: dates },
          include: { category: true, paidBy: true, splits: true },
          orderBy: { expenseDate: "asc" },
        }),
        db.householdMember.findMany({ where: { householdId }, orderBy: { joinedAt: "asc" } }),
      ]);
      return [
        ["Date", "Title", "Category", "Amount (INR)", "Paid by", "Payment method", "Type", "Split", ...members.map((m) => `${m.displayName}'s share`), "Recorded from", "Description"],
        ...rows.map((e) => [
          formatDate(e.expenseDate), e.title, e.category.name, fromPaise(toPaise(e.amount)), e.paidBy.displayName,
          PAYMENT_METHODS[e.paymentMethod], e.scope === "SHARED" ? "Shared" : "Individual", e.scope === "SHARED" ? e.splitType.toLowerCase() : "",
          ...members.map((m) => fromPaise(toPaise(e.splits.find((s) => s.memberId === m.id)?.amount))),
          EXPENSE_SOURCES[e.source], e.description,
        ]),
      ];
    }
    case "settlements": {
      const rows = await db.settlement.findMany({
        where: { householdId, voidedAt: null, settledOn: dates },
        include: { fromMember: true, toMember: true },
        orderBy: { settledOn: "asc" },
      });
      return [
        ["Date", "From", "To", "Amount (INR)", "Payment method", "Reference", "Notes"],
        ...rows.map((s) => [formatDate(s.settledOn), s.fromMember.displayName, s.toMember.displayName, fromPaise(toPaise(s.amount)), PAYMENT_METHODS[s.paymentMethod], s.reference, s.notes]),
      ];
    }
    case "purchases": {
      const rows = await db.groceryPurchaseItem.findMany({
        where: { purchase: { householdId, voidedAt: null, purchaseDate: dates } },
        include: { purchase: { include: { purchasedBy: true } }, item: { include: { category: true } } },
        orderBy: [{ purchase: { purchaseDate: "asc" } }, { sortOrder: "asc" }],
      });
      return [
        ["Date", "Store", "Product", "Category", "Brand", "Quantity", "Unit", "Unit price (INR)", "Total (INR)", "Purchased by"],
        ...rows.map((l) => [
          formatDate(l.purchase.purchaseDate), l.purchase.storeName, l.productName, l.item.category.name, l.brand, l.quantity.toString(),
          unitLabel(l.unit as UnitCode), l.unitPrice.toFixed(2), l.totalPrice.toFixed(2), l.purchase.purchasedBy.displayName,
        ]),
      ];
    }
    case "bills": {
      const rows = await db.billPayment.findMany({ where: { householdId, dueDate: dates }, include: { paidBy: true, reading: true }, orderBy: { dueDate: "asc" } });
      return [
        ["Due date", "Type", "Title", "Amount (INR)", "Status", "Paid on", "Paid by", "Previous reading", "Current reading", "Units", "Reference"],
        ...rows.map((b) => [
          formatDate(b.dueDate), BILL_TYPES[b.type], b.title, b.amount.toFixed(2), b.status.toLowerCase(), b.paidDate ? formatDate(b.paidDate) : "",
          b.paidBy?.displayName, b.reading?.previousReading.toString(), b.reading?.currentReading.toString(), b.reading?.unitsConsumed.toString(), b.reference,
        ]),
      ];
    }
    case "meter": {
      const rows = await db.meterReading.findMany({ where: { householdId, date: dates }, include: { notedBy: true }, orderBy: { date: "asc" } });
      return [["Date", "Reading", "New meter", "Noted by"], ...rows.map((r) => [formatDate(r.date), r.reading.toString(), r.newMeter ? "Yes" : "", r.notedBy.displayName])];
    }
    case "deliveries": {
      const rows = await deliveryHistory(ctx, range.from, range.to);
      return [
        ["Date", "Delivery", "Quantity", "Unit", "Price (INR)", "Amount (INR)"],
        ...rows.map((d) => [formatDate(d.date), d.name, milliToInput(d.quantity), d.unitName, fromPaise(d.unitPrice), fromPaise(d.amount)]),
      ];
    }
    case "chores": {
      const rows = await db.choreLog.findMany({ where: { householdId, doneOn: dates }, include: { chore: true, doneBy: true }, orderBy: [{ doneOn: "asc" }, { createdAt: "asc" }] });
      return [["Done on", "Chore", "Was due", "Done by"], ...rows.map((r) => [formatDate(r.doneOn), r.chore.title, formatDate(r.wasDue), r.doneBy.displayName])];
    }
    case "attendance": {
      const rows = await db.staffAttendance.findMany({ where: { householdId, date: dates }, include: { staff: true, markedBy: true }, orderBy: [{ date: "asc" }, { visit: "asc" }] });
      const byDay = Map.groupBy(rows, (a) => `${toISO(a.date)}:${a.staffId}`);
      const unique = (values: (string | null)[]) => [...new Set(values.filter(Boolean))].join(", ");
      return [
        ["Date", "Name", "Morning", "Evening", "Notes", "Marked by"],
        ...[...byDay.values()].map((visits) => {
          const status = (visit: "MORNING" | "EVENING") => {
            const mark = visits.find((a) => a.visit === visit);
            return mark ? ATTENDANCE[mark.status] : "";
          };
          return [formatDate(visits[0].date), visits[0].staff.name, status("MORNING"), status("EVENING"), unique(visits.map((a) => a.notes)), unique(visits.map((a) => a.markedBy.displayName))];
        }),
      ];
    }
    case "salaries": {
      const rows = (await householdReport(ctx, range)).salaries;
      return [["Paid on", "Name", "Salary month", "Amount (INR)", "Paid by"], ...rows.map((s) => [formatDate(s.date), s.staff, s.month, fromPaise(s.amount), s.by])];
    }
    case "maintenance": {
      const rows = (await householdReport(ctx, range)).maintenance;
      return [["Date", "Task", "Category", "Amount (INR)"], ...rows.map((m) => [formatDate(m.date), m.title, m.category.toLowerCase(), fromPaise(m.amount)])];
    }
    case "stock": {
      const rows = await db.inventoryMovement.findMany({
        where: { householdId, createdAt: { gte: new Date(`${range.from}T00:00:00+05:30`), lte: new Date(`${range.to}T23:59:59.999+05:30`) } },
        include: { item: true, createdBy: true },
        orderBy: { createdAt: "asc" },
      });
      return [
        ["Date", "Item", "Movement", "Change", "Balance", "Unit", "Reason", "By"],
        ...rows.map((m) => [
          formatDate(todayISO(m.createdAt)), m.item.name, MOVEMENT_TYPES[m.type], fromMilli(toMilli(m.quantityDelta)), fromMilli(toMilli(m.balanceAfter)),
          unitLabel(m.item.unit as UnitCode), m.reason, m.createdBy?.displayName,
        ]),
      ];
    }
  }
}

export const monthRange = (month: string): Range => ({ from: monthStart(month), to: monthEnd(month) });
