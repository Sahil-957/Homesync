import type { Metadata } from "next";
import { Gauge, Plus, Trash2, Zap } from "lucide-react";
import { EmptyState, Figure, FigureStrip, Notice, PageHeader, Panel, PanelLink } from "@/components/app/primitives";
import { MonthlyBars } from "@/components/charts/charts";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatDayMonth, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { formatUnits } from "@/lib/units";
import { deleteMeterReading } from "@/server/actions/house";
import { requirePageCtx } from "@/server/context";
import { listBills, listSchedules } from "@/server/services/bills";
import { getElectricity } from "@/server/services/electricity";
import { listCategories } from "@/server/services/households";
import { BillDialog, ScheduleDialog } from "../bills/bill-dialogs";
import { BillRow } from "../bills/bill-row";
import { MeterDialog, RateDialog } from "./meter-dialogs";

export const metadata: Metadata = { title: "Electricity" };

/** Estimates are rounded to the rupee, so they do not look more certain than they are. */
const about = (paise: number) => formatPaise(Math.round(paise / 100) * 100);

export default async function ElectricityPage() {
  const ctx = await requirePageCtx();
  const today = todayISO();
  const [power, pending, schedules, categories] = await Promise.all([
    getElectricity(ctx, today),
    listBills(ctx, { status: "PENDING", type: "ELECTRICITY" }, today),
    listSchedules(ctx),
    listCategories(ctx.householdId, "EXPENSE"),
  ]);
  const { estimate, last, lastNoted, measured } = power;
  const latest = estimate?.latest ?? lastNoted;
  const reminded = schedules.some((s) => s.type === "ELECTRICITY" && s.active);
  const meter = (trigger: React.ReactNode, param?: string) => <MeterDialog last={latest} today={today} trigger={trigger} param={param} />;
  const bill = { today, lastReading: last?.reading ?? power.readings.at(-1)?.reading ?? null, noted: lastNoted };
  const lastPerDay = last?.days ? last.units / last.days : null;

  return (
    <>
      <PageHeader title="Electricity" description="Note the meter now and then to see what you use and what the next bill may come to.">
        <BillDialog {...bill} trigger={<Button variant="outline"><Plus /> Add bill</Button>} />
        {meter(<Button><Gauge /> Note meter</Button>, "reading")}
      </PageHeader>

      {!estimate && pending.length === 0 ? (
        <Panel>
          <EmptyState icon={Zap} title="Start with today’s meter reading" action={meter(<Button><Gauge /> Note meter</Button>)}>
            Read the number on your meter and save it here. After the second reading, HomeSync shows the units you use each day and estimates the bill.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <FigureStrip>
            <Figure label={last ? "Units since the last bill" : "Units so far"} value={measured && estimate ? formatUnits(estimate.units) : "–"} hint={measured && estimate ? `${formatDayMonth(estimate.since)} to ${formatDayMonth(estimate.latest.date)}` : "Note the meter to see this"} />
            <Figure label="Used each day" value={estimate?.perDay != null ? formatUnits(estimate.perDay) : "–"} hint={measured && lastPerDay ? `${formatUnits(lastPerDay)} a day on the last bill` : measured ? "On average" : last ? "From the last bill" : undefined} />
            <Figure
              label="Next bill, about"
              value={estimate?.projectedAmount != null ? about(estimate.projectedAmount) : "–"}
              hint={estimate?.projectedUnits != null ? `${Math.round(estimate.projectedUnits / 100)} units over ${estimate.cycleDays} days` : undefined}
              tone={measured && last && estimate?.projectedUnits != null && estimate.projectedUnits > last.units * 1.25 ? "warn" : undefined}
            />
            <Figure
              label="Cost of a unit"
              value={estimate?.paisePerUnit != null ? formatPaise(Math.round(estimate.paisePerUnit)) : "Not set"}
              hint={
                <span className="inline-flex flex-wrap items-center gap-x-1.5">
                  {power.rate !== null ? "Set by you" : last ? "From your last bill" : ""}
                  <RateDialog rate={power.rate} fixed={power.fixed} trigger={<button type="button" className="font-medium text-primary hover:underline">{estimate?.paisePerUnit != null ? "Change" : "Set it"}</button>} />
                </span>
              }
            />
          </FigureStrip>
          {!measured && <Notice>{last ? "Note the meter today to see how much you have used since the last bill." : "Note the meter again in a day or two. Two readings are needed to work out what you use."}</Notice>}
          {measured && last && estimate?.projectedUnits != null && estimate.projectedUnits > last.units * 1.25 && (
            <Notice tone="warn">You are heading for {Math.round(estimate.projectedUnits / 100)} units. The last bill was {Math.round(last.units / 100)}.</Notice>
          )}
        </>
      )}

      {pending.length > 0 && (
        <Panel title="Bills to pay" flush action={<PanelLink href="/bills?view=paid">Paid bills</PanelLink>}>
          <ul className="divide-y">{pending.map((b) => <BillRow key={b.id} bill={b} members={ctx.members} me={ctx.memberId} {...bill} />)}</ul>
        </Panel>
      )}

      {!reminded && (
        <Panel>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm">Get a reminder before each electricity bill is due.</p>
            <ScheduleDialog type="ELECTRICITY" categories={categories} today={today} trigger={<Button size="sm" variant="outline">Set up reminders</Button>} />
          </div>
        </Panel>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {power.bills.length > 0 && (
          <Panel title="Units on each bill" flush>
            {power.monthly.length > 1 && <div className="px-4 pt-4 sm:px-5"><MonthlyBars data={power.monthly} name="Used" unit="units" label="Electricity units billed each month" hue="orange" /></div>}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4 sm:pl-5">Read on</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Bill</TableHead>
                  <TableHead className="pr-4 text-right sm:pr-5">Each unit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {power.bills.slice(0, 12).map((b) => (
                  <TableRow key={b.dueDate + b.reading} className="tabular-nums">
                    <TableCell className="pl-4 sm:pl-5">{formatDate(b.date)}</TableCell>
                    <TableCell className="text-right font-medium">{formatUnits(b.units)}</TableCell>
                    <TableCell className="text-right">{formatPaise(b.amount)}</TableCell>
                    <TableCell className="pr-4 text-right text-muted-foreground sm:pr-5">{b.units > 0 ? formatPaise(Math.round((b.amount / b.units) * 100)) : "–"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        )}
        {power.readings.length > 0 && (
          <Panel title="Meter readings" description="Everything you have noted between bills" flush>
            <ul className="divide-y">
              {power.readings.slice(0, 20).map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2.5 pr-2 pl-4 sm:pl-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium tabular-nums">{formatUnits(r.reading)}{r.newMeter && <span className="ml-2 text-[0.82rem] font-normal text-muted-foreground">new meter</span>}</p>
                    <p className="truncate text-[0.82rem] text-muted-foreground">{formatDate(r.date)}, {r.by}</p>
                  </div>
                  {r.units !== null && (
                    <p className="text-right text-sm tabular-nums">
                      {formatUnits(r.units)} units
                      <span className="block text-[0.8rem] text-muted-foreground">{formatUnits(r.perDay ?? 0)} a day</span>
                    </p>
                  )}
                  <ActionButton size="icon-sm" variant="ghost" aria-label={`Remove the reading of ${formatDate(r.date)}`} action={deleteMeterReading} input={{ id: r.id }} successMessage="Reading removed" confirm={{ title: "Remove this reading?", body: `${formatUnits(r.reading)} on ${formatDate(r.date)}. Estimates are worked out again without it.`, label: "Remove reading" }}><Trash2 /></ActionButton>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </>
  );
}
