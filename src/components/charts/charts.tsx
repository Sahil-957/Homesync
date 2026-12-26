"use client";

import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Hue } from "@/components/app/hues";
import { formatDate, formatDayMonth, formatMonth } from "@/lib/dates";
import { formatPaise, formatPaiseCompact } from "@/lib/money";

/** Series colours follow the person or measure, never the ranking. */
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" };
const GRID = "var(--border)";
const shortMonth = (month: string) => formatMonth(month).replace(/ 20(\d\d)$/, " ’$1");

function Frame({ label, height = 230, legend, children }: { label: string; height?: number; legend?: { name: string; color: string; line?: boolean }[]; children: ReactNode }) {
  return (
    <figure role="group" aria-label={label}>
      {legend && (
        <figcaption className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[0.8rem]">
          {legend.map((item) => (
            <span key={item.name} className="inline-flex items-center gap-1.5">
              <span className={item.line ? "h-0.5 w-3.5" : "size-2.5 rounded-[3px]"} style={{ background: item.color }} aria-hidden />
              {item.name}
            </span>
          ))}
        </figcaption>
      )}
      <div className="overflow-hidden print:h-auto!" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height }}>
          {children as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

type TipRow = { name: string; value: string; color?: string };
type TipProps<T> = { active?: boolean; payload?: readonly { payload?: T }[]; title: (row: T) => string; rows: (row: T) => TipRow[] };

function Tip<T>({ active, payload, title, rows }: TipProps<T>) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-[0.8rem] shadow-md">
      <p className="mb-1 font-medium">{title(row)}</p>
      {rows(row).map((r) => (
        <p key={r.name} className="flex items-center justify-between gap-5">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {r.color && <span className="size-2 rounded-[2px]" style={{ background: r.color }} />}
            {r.name}
          </span>
          <span className="font-medium tabular-nums">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

const xAxis = { tickLine: false, axisLine: false, tick: AXIS, interval: "preserveStartEnd" as const, minTickGap: 12 };
const yAxis = { tickLine: false, axisLine: false, tick: AXIS, width: 46, tickCount: 4 };
const cursor = { fill: "var(--muted)" };

export type MonthPoint = { month: string; amount: number };

/** One measure per month, in rupees or another unit. */
export function MonthlyBars({ data, name, unit = "money", label, hue = "blue" }: { data: MonthPoint[]; name: string; unit?: "money" | "units"; label: string; hue?: Hue }) {
  const format = (v: number) => (unit === "money" ? formatPaise(v) : `${v} units`);
  return (
    <Frame label={label}>
      <BarChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="month" tickFormatter={shortMonth} {...xAxis} />
        <YAxis {...yAxis} tickFormatter={(v: number) => (unit === "money" ? formatPaiseCompact(v) : String(v))} />
        <Tooltip cursor={cursor} content={(p) => <Tip<MonthPoint> active={p.active} payload={p.payload} title={(r) => formatMonth(r.month)} rows={(r) => [{ name, value: format(r.amount) }]} />} />
        <Bar dataKey="amount" fill={`var(--fill-${hue})`} radius={[6, 6, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </Frame>
  );
}

type ContributionRow = { month: string; paid: Record<string, number> };

/** What each person paid per month, side by side. */
export function ContributionChart({ members, months }: { members: { id: string; name: string }[]; months: ContributionRow[] }) {
  const series = members.map((m, i) => ({ ...m, color: SERIES[i % SERIES.length] }));
  // Keeps each month’s bars side by side, and narrow enough for a long range on a phone.
  const barSize = Math.min(18, Math.max(3, Math.floor((240 / Math.max(1, months.length) - 4) / Math.max(1, members.length))));
  return (
    <Frame label="Contribution per person each month" legend={series}>
      <BarChart data={months} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} barGap={2}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="month" tickFormatter={shortMonth} {...xAxis} />
        <YAxis {...yAxis} tickFormatter={formatPaiseCompact} />
        <Tooltip
          cursor={cursor}
          content={(p) => <Tip<ContributionRow> active={p.active} payload={p.payload} title={(r) => formatMonth(r.month)} rows={(r) => series.map((s) => ({ name: s.name, color: s.color, value: formatPaise(r.paid[s.id] ?? 0) }))} />}
        />
        {series.map((s) => (
          <Bar key={s.id} dataKey={(row: ContributionRow) => row.paid[s.id] ?? 0} name={s.name} fill={s.color} radius={[Math.min(4, barSize / 2), Math.min(4, barSize / 2), 0, 0]} barSize={barSize} isAnimationActive={false} />
        ))}
      </BarChart>
    </Frame>
  );
}

type BudgetRow = { month: string; budget: number; actual: number };

/** Actual spending as bars, with the budget in force drawn as a stepped line. */
export function BudgetChart({ data }: { data: BudgetRow[] }) {
  const rows = data.map((d) => ({ ...d, limit: d.budget || null }));
  return (
    <Frame label="Spending against budget each month" legend={[{ name: "Spent", color: SERIES[0] }, { name: "Budget", color: "var(--muted-foreground)", line: true }]}>
      <ComposedChart data={rows} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="month" tickFormatter={shortMonth} {...xAxis} />
        <YAxis {...yAxis} tickFormatter={formatPaiseCompact} />
        <Tooltip
          cursor={cursor}
          content={(p) => (
            <Tip<BudgetRow>
              active={p.active}
              payload={p.payload}
              title={(r) => formatMonth(r.month)}
              rows={(r) => [
                { name: "Spent", value: formatPaise(r.actual), color: SERIES[0] },
                { name: "Budget", value: r.budget ? formatPaise(r.budget) : "Not set" },
              ]}
            />
          )}
        />
        <Bar dataKey="actual" fill={SERIES[0]} radius={[6, 6, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        <Line dataKey="limit" type="step" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" dot={rows.length === 1 ? { r: 4 } : false} activeDot={false} isAnimationActive={false} />
      </ComposedChart>
    </Frame>
  );
}

type PricePoint = { date: string; store: string; price: number };

export function PriceChart({ data, unit, average }: { data: PricePoint[]; unit: string; average: number }) {
  const rows = data.map((d, i) => ({ ...d, key: `${d.date}#${i}` }));
  return (
    <Frame label={`Price per ${unit} at each purchase`} height={220} legend={[{ name: "Price paid", color: SERIES[0], line: true }, { name: `Average, ${formatPaise(average)}`, color: "var(--muted-foreground)", line: true }]}>
      <LineChart data={rows} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="key" tickFormatter={(key: string) => formatDayMonth(key.split("#")[0])} {...xAxis} />
        <YAxis {...yAxis} domain={[(min: number) => Math.floor((min * 0.9) / 100) * 100, (max: number) => Math.ceil((max * 1.1) / 100) * 100]} tickFormatter={formatPaiseCompact} />
        <Tooltip
          cursor={{ stroke: "var(--border)" }}
          content={(p) => <Tip<PricePoint> active={p.active} payload={p.payload} title={(r) => formatDate(r.date)} rows={(r) => [{ name: r.store, value: `${formatPaise(r.price)} / ${unit}` }]} />}
        />
        <ReferenceLine y={average} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" />
        <Line dataKey="price" type="linear" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4, fill: SERIES[0], stroke: "var(--card)", strokeWidth: 2 }} activeDot={{ r: 6, stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={false} />
      </LineChart>
    </Frame>
  );
}
