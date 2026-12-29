import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { cn } from "cn";
import { BarList } from "@/components/charts/bar-list";
import { BudgetChart, ContributionChart, MonthlyBars } from "@/components/charts/charts";
import { DateRangeFilter } from "@/components/app/filters";
import { categoryStyle } from "@/components/app/category-style";
import { EmptyState, Figure, FigureStrip, LinkTabs, Meter, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { formatDays } from "@/lib/attendance";
import { BILL_TYPES, MAINTENANCE_CATEGORIES } from "@/lib/constants";
import { formatDate, formatMonth, isISODate, monthEnd, monthOf, monthStart, shiftMonth, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { oneOf, pick, type SearchParams } from "@/lib/search-params";
import { formatQty, unitLabel } from "@/lib/units";
import { requirePageCtx, type Ctx } from "@/server/context";
import { EXPORTS, financialReport, groceryReport, householdReport, utilityReport, type ExportName, type Range } from "@/server/services/reports";
import { ChartTable, DataTable, ReportActions } from "./report-parts";

export const metadata: Metadata = { title: "Reports" };

const VIEWS = ["financial", "grocery", "utility", "household"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABELS: Record<View, string> = { financial: "Money", grocery: "Groceries", utility: "Bills and rent", household: "Household" };
const VIEW_EXPORTS: Record<View, ExportName[]> = {
  financial: ["expenses", "settlements"],
  grocery: ["purchases", "stock"],
  utility: ["bills", "meter"],
  household: ["attendance", "salaries", "deliveries", "chores", "maintenance"],
};

/** The longest range a report covers, so a mistyped year cannot ask for a century of months. */
const MAX_MONTHS = 36;

function periods(today: string): { value: string; label: string; from: string; to: string }[] {
  const month = monthOf(today);
  const year = today.slice(0, 4);
  const lastYear = String(Number(year) - 1);
  return [
    { value: "month", label: "This month", from: monthStart(month), to: monthEnd(month) },
    { value: "3m", label: "3 months", from: monthStart(shiftMonth(month, -2)), to: monthEnd(month) },
    { value: "6m", label: "6 months", from: monthStart(shiftMonth(month, -5)), to: monthEnd(month) },
    { value: "year", label: year, from: `${year}-01-01`, to: `${year}-12-31` },
    { value: "last-year", label: lastYear, from: `${lastYear}-01-01`, to: `${lastYear}-12-31` },
  ];
}

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const view = oneOf(params.view, VIEWS, "financial");
  const presets = periods(todayISO());
  const from = pick(params.from);
  const to = pick(params.to);
  const custom = from && to && isISODate(from) && isISODate(to) && from <= to ? { from: from < monthStart(shiftMonth(monthOf(to), 1 - MAX_MONTHS)) ? monthStart(shiftMonth(monthOf(to), 1 - MAX_MONTHS)) : from, to } : null;
  const preset = custom ? undefined : (presets.find((p) => p.value === pick(params.period)) ?? presets[2]);
  const range: Range = custom ?? { from: preset!.from, to: preset!.to };
  const rangeQuery = custom ? `from=${range.from}&to=${range.to}` : `period=${preset!.value}`;

  return (
    <>
      <PageHeader title="Reports" description={`${formatDate(range.from)} to ${formatDate(range.to)}`}>
        <ReportActions exports={VIEW_EXPORTS[view].map((value) => ({ value, label: EXPORTS[value] }))} from={range.from} to={range.to} />
      </PageHeader>
      <LinkTabs current={view} tabs={VIEWS.map((v) => ({ value: v, label: VIEW_LABELS[v], href: `/reports?view=${v}&${rangeQuery}` }))} />
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <div className="flex w-full justify-between gap-0.5 rounded-lg bg-secondary p-1 sm:w-auto sm:gap-1">
          {presets.map((p) => (
            <Link key={p.value} href={`/reports?view=${view}&period=${p.value}`} aria-current={preset?.value === p.value ? "true" : undefined} className={cn("inline-flex h-9 items-center rounded-md px-2 text-[0.82rem] whitespace-nowrap sm:px-3 font-medium text-muted-foreground hover:text-foreground md:h-7", preset?.value === p.value && "bg-card text-foreground shadow-sm")}>
              {p.label}
            </Link>
          ))}
        </div>
        <DateRangeFilter key={`${range.from}${range.to}`} from={range.from} to={range.to} />
      </div>
      {view === "financial" && <Financial ctx={ctx} range={range} />}
      {view === "grocery" && <Grocery ctx={ctx} range={range} />}
      {view === "utility" && <Utility ctx={ctx} range={range} />}
      {view === "household" && <Household ctx={ctx} range={range} />}
    </>
  );
}

const Nothing = ({ children }: { children: string }) => (
  <Panel>
    <EmptyState icon={BarChart3} title="Nothing recorded in this period">{children}</EmptyState>
  </Panel>
);
const share = (part: number, whole: number) => (!whole ? undefined : part / whole < 0.005 ? "<1%" : `${Math.round((part / whole) * 100)}%`);
type Props = { ctx: Ctx; range: Range };

async function Financial({ ctx, range }: Props) {
  const r = await financialReport(ctx, range);
  if (r.count === 0 && r.personal === 0) return <Nothing>Add expenses, or choose a longer period.</Nothing>;
  const active = r.months.filter((m) => m.total > 0).length;
  const hasBudget = r.budgets.some((b) => b.budget > 0);
  const people = r.members.filter((m) => m.paid || m.share);
  return (
    <>
      <FigureStrip>
        <Figure label="Shared spending" value={formatPaise(r.total)} hint={`${r.count} ${r.count === 1 ? "expense" : "expenses"}`} />
        <Figure label="Monthly average" value={formatPaise(active ? Math.round(r.total / active) : 0)} hint="Months with spending" />
        {people.map((m) => <Figure key={m.id} label={`${m.name} paid`} value={formatPaise(m.paid)} hint={`Fair share ${formatPaise(m.share)}`} />)}
        {r.personal > 0 && <Figure label="Personal expenses" value={formatPaise(r.personal)} hint="Not part of shared totals" />}
      </FigureStrip>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Spending by month">
          <MonthlyBars data={r.months.map((m) => ({ month: m.month, amount: m.total }))} name="Shared spending" label="Shared spending each month" />
          <ChartTable><DataTable columns={["Month", "Shared spending"]} rows={r.months.map((m) => [formatMonth(m.month), formatPaise(m.total)])} /></ChartTable>
        </Panel>
        <Panel title="Who paid">
          <ContributionChart members={r.members} months={r.months} />
          <ChartTable><DataTable columns={["Month", ...r.members.map((m) => m.name)]} rows={r.months.map((m) => [formatMonth(m.month), ...r.members.map((p) => formatPaise(m.paid[p.id] ?? 0))])} /></ChartTable>
        </Panel>
        <Panel title="Where the money went">
          <BarList rows={r.categories.map((c) => ({ ...categoryStyle(c.key), name: c.name, amount: c.amount, value: formatPaise(c.amount), hint: share(c.amount, r.total) }))} />
        </Panel>
        {hasBudget && (
          <Panel title="Budget and actual">
            <BudgetChart data={r.budgets} />
            <ChartTable><DataTable columns={["Month", "Budget", "Spent"]} rows={r.budgets.map((b) => [formatMonth(b.month), b.budget ? formatPaise(b.budget) : "Not set", formatPaise(b.actual)])} /></ChartTable>
            {r.categoryBudgets.length > 0 && (
              <div className="mt-5 space-y-3">
                <h3 className="text-sm font-semibold">Category budgets, {formatMonth(r.latestMonth)}</h3>
                {r.categoryBudgets.map((c) => (
                  <div key={c.name} className="text-sm">
                    <div className="mb-1 flex justify-between gap-3"><span>{c.name}</span><span className="tabular-nums">{formatPaise(c.spent)} of {formatPaise(c.budget)}</span></div>
                    <Meter value={c.spent} max={c.budget} label={`${c.name} budget used`} />
                  </div>
                ))}
              </div>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}

async function Grocery({ ctx, range }: Props) {
  const r = await groceryReport(ctx, range);
  if (r.purchases === 0 && r.usage.length === 0) return <Nothing>Record grocery purchases to see spending, prices and usage here.</Nothing>;
  return (
    <>
      <FigureStrip>
        <Figure label="Grocery spending" value={formatPaise(r.total)} />
        <Figure label="Purchases" value={r.purchases} />
        <Figure label="Average bill" value={formatPaise(r.purchases ? Math.round(r.total / r.purchases) : 0)} />
      </FigureStrip>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Grocery spending by month">
          <MonthlyBars data={r.months} name="Groceries" label="Grocery spending each month" hue="green" />
          <ChartTable><DataTable columns={["Month", "Groceries"]} rows={r.months.map((m) => [formatMonth(m.month), formatPaise(m.amount)])} /></ChartTable>
        </Panel>
        {r.stores.length > 0 && (
          <Panel title="Spending by store">
            <BarList rows={r.stores.map((s) => ({ hue: "green" as const, name: s.name, amount: s.amount, value: formatPaise(s.amount), hint: `${s.purchases} ${s.purchases === 1 ? "visit" : "visits"}` }))} />
          </Panel>
        )}
        {r.products.length > 0 && (
          <Panel title="Bought most often" flush>
            <DataTable columns={["Product", "Times", "Quantity", "Spent"]} rows={r.products.map((p) => [p.name, p.times, formatQty(p.quantity, p.unit), formatPaise(p.amount)])} />
          </Panel>
        )}
        {r.priceChanges.length > 0 && (
          <Panel title="Latest price changes" description="Compared with the purchase before" flush>
            <DataTable columns={["Product", "Before", "Now", "Change"]} rows={r.priceChanges.map((p) => [<Link key={p.itemId} href={`/inventory/${p.itemId}`} className="hover:underline">{p.name}</Link>, formatPaise(p.previous ?? 0), `${formatPaise(p.current)}/${unitLabel(p.unit)}`, <span key="c" className={p.change! > 0 ? "text-warning" : "text-primary"}>{p.change! > 0 ? "+" : "−"}{Math.abs(p.change!)}%</span>])} />
          </Panel>
        )}
        {r.usage.length > 0 && (
          <Panel title="Used and wasted" flush>
            <DataTable columns={["Item", "Used", "Wasted"]} rows={r.usage.map((u) => [u.name, u.used ? formatQty(u.used, u.unit) : "—", u.wasted ? formatQty(u.wasted, u.unit) : "—"])} />
          </Panel>
        )}
      </div>
    </>
  );
}

async function Utility({ ctx, range }: Props) {
  const r = await utilityReport(ctx, range);
  if (r.payments.length === 0 && r.rent.length === 0 && r.electricity.every((e) => !e.units && !e.amount)) return <Nothing>Pay rent or a bill to see it here.</Nothing>;
  const units = r.electricity.reduce((s, e) => s + e.units, 0);
  const power = r.electricity.reduce((s, e) => s + e.amount, 0);
  const hasPower = units > 0 || power > 0;
  return (
    <>
      <FigureStrip>
        <Figure label="Bills and rent paid" value={formatPaise(r.total)} />
        {hasPower && <Figure label="Electricity used" value={`${Math.round(units * 100) / 100} units`} />}
        {hasPower && <Figure label="Electricity cost" value={formatPaise(power)} hint={units ? `${formatPaise(Math.round(power / units))} per unit` : undefined} />}
      </FigureStrip>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {hasPower && (
          <>
            <Panel title="Electricity used">
              <MonthlyBars data={r.electricity.map((e) => ({ month: e.month, amount: e.units }))} unit="units" name="Used" label="Electricity units each month" hue="orange" />
              <ChartTable><DataTable columns={["Month", "Units", "Cost"]} rows={r.electricity.map((e) => [formatMonth(e.month), e.units, formatPaise(e.amount)])} /></ChartTable>
            </Panel>
            <Panel title="Electricity cost">
              <MonthlyBars data={r.electricity.map((e) => ({ month: e.month, amount: e.amount }))} name="Cost" label="Electricity cost each month" hue="orange" />
              <ChartTable><DataTable columns={["Month", "Units", "Cost"]} rows={r.electricity.map((e) => [formatMonth(e.month), e.units, formatPaise(e.amount)])} /></ChartTable>
            </Panel>
          </>
        )}
        {r.byType.length > 0 && <Panel title="Paid by type"><BarList rows={r.byType.map((t) => ({ ...categoryStyle(t.type), name: BILL_TYPES[t.type], amount: t.amount, value: formatPaise(t.amount), hint: share(t.amount, r.total) }))} /></Panel>}
        {r.rent.length > 0 && (
          <Panel title="Rent history" flush>
            <DataTable columns={["Due", "Amount", "Paid"]} rows={r.rent.map((b) => [formatDate(b.dueDate), formatPaise(b.amount), b.paid ? <span key={b.id}>{formatDate(b.paidDate)}, {b.paidBy}{b.late && <Pill tone="warn" className="ml-2">Late</Pill>}</span> : <Pill key={b.id}>Not paid</Pill>])} />
          </Panel>
        )}
        {r.payments.length > 0 && (
          <Panel title="Payment history" flush className="lg:col-span-2">
            <DataTable text={[1]} columns={["Bill", "Paid by", "Paid on", "Amount"]} rows={r.payments.map((b) => [b.title, b.paidBy, formatDate(b.paidDate), formatPaise(b.amount)])} />
          </Panel>
        )}
      </div>
    </>
  );
}

async function Household({ ctx, range }: Props) {
  const r = await householdReport(ctx, range);
  if (!r.attendance.length && !r.salaries.length && !r.maintenance.length && !r.suppliesTotal) return <Nothing>Attendance, salary, repairs and household supplies are summarised here.</Nothing>;
  const month = (pickValue: "maintenance" | "supplies") => r.months.map((m) => ({ month: m.month, amount: m[pickValue] }));
  return (
    <>
      <FigureStrip>
        <Figure label="Maid salary paid" value={formatPaise(r.salaryTotal)} />
        <Figure label="Maintenance" value={formatPaise(r.maintenanceTotal)} />
        <Figure label="Household supplies" value={formatPaise(r.suppliesTotal)} />
      </FigureStrip>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {r.attendance.length > 0 && (
          <Panel title="Maid attendance" description="In days. One visit counts as half a day." flush>
            <DataTable columns={["Month", "Present", "Absent", "Leave", "Holiday"]} rows={r.attendance.map((a) => [<span key={a.month}>{formatMonth(a.month)}<span className="block text-xs font-normal text-muted-foreground">{a.staff}</span></span>, ...[a.PRESENT, a.ABSENT, a.LEAVE, a.HOLIDAY].map(formatDays)])} />
          </Panel>
        )}
        {r.salaries.length > 0 && (
          <Panel title="Salary payments" flush>
            <DataTable text={[1]} columns={["Paid on", "For", "Amount"]} rows={r.salaries.map((s) => [<span key={s.id}>{formatDate(s.date)}<span className="block text-xs font-normal text-muted-foreground">by {s.by}</span></span>, `${s.staff}, ${formatMonth(s.month)}`, formatPaise(s.amount)])} />
          </Panel>
        )}
        {r.maintenanceTotal > 0 && (
          <Panel title="Maintenance by month">
            <MonthlyBars data={month("maintenance")} name="Maintenance" label="Maintenance spending each month" hue="orange" />
            <ChartTable><DataTable columns={["Month", "Maintenance"]} rows={month("maintenance").map((m) => [formatMonth(m.month), formatPaise(m.amount)])} /></ChartTable>
          </Panel>
        )}
        {r.suppliesTotal > 0 && (
          <Panel title="Household supplies by month">
            <MonthlyBars data={month("supplies")} name="Supplies" label="Household supplies spending each month" />
            <ChartTable><DataTable columns={["Month", "Supplies"]} rows={month("supplies").map((m) => [formatMonth(m.month), formatPaise(m.amount)])} /></ChartTable>
          </Panel>
        )}
        {r.maintenance.length > 0 && (
          <Panel title="Maintenance costs" flush className="lg:col-span-2">
            <DataTable text={[1]} columns={["Task", "Category", "Date", "Amount"]} rows={r.maintenance.map((m) => [m.title, MAINTENANCE_CATEGORIES[m.category], formatDate(m.date), formatPaise(m.amount)])} />
          </Panel>
        )}
      </div>
    </>
  );
}
