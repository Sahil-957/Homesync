import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock, Plane, Plus, Wallet } from "lucide-react";
import { categoryStyle } from "@/components/app/category-style";
import { MonthStepper } from "@/components/app/filters";
import { EmptyState, Figure, FigureStrip, IconTile, PageHeader, Panel } from "@/components/app/primitives";
import { BarList } from "@/components/charts/bar-list";
import { Button } from "@/components/ui/button";
import { OWN_KINDS } from "@/lib/constants";
import { dayLabel, formatDate, formatDayMonth, formatMonth, monthOf, shiftMonth, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pastMonth, pick, type SearchParams } from "@/lib/search-params";
import { requirePageCtx } from "@/server/context";
import { getOwnMonth, getTrip, listTrips, type OwnExpenseDTO } from "@/server/services/own-expenses";
import { OwnExpenseDialog, OwnExpenseRow } from "./own-expense-dialog";

export const metadata: Metadata = { title: "My expenses" };

const between = (from: string, to: string) => (from === to ? formatDate(from) : `${from.slice(0, 4) === to.slice(0, 4) ? formatDayMonth(from) : formatDate(from)} to ${formatDate(to)}`);

export default async function MyExpensesPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const today = todayISO();
  const name = pick(params.trip);
  const trips = await listTrips(ctx);
  const names = trips.map((t) => t.name);

  if (name) {
    const { expenses, total, kinds } = await getTrip(ctx, name);
    const title = expenses[0]?.trip ?? name;
    const options = { today, trips: names, trip: title };
    return (
      <>
        <PageHeader title={title} description={expenses.length ? between(expenses.at(-1)!.date, expenses[0].date) : "Nothing is saved for this trip."}>
          <Button asChild variant="ghost"><Link href="/my-expenses"><ArrowLeft /> My expenses</Link></Button>
          <OwnExpenseDialog {...options} trigger={<Button><Plus /> Add to this trip</Button>} />
        </PageHeader>
        {expenses.length > 0 && (
          <div className="grid items-start gap-5 lg:grid-cols-5">
            <Panel className="lg:order-2 lg:col-span-2" title={`${formatPaise(total)} in all`}><Kinds rows={kinds} /></Panel>
            <Panel className="lg:col-span-3" title="What you paid" flush><Days expenses={expenses} {...options} /></Panel>
          </div>
        )}
      </>
    );
  }

  const month = pastMonth(params.month, today);
  const { expenses, total, kinds, before, houseShare } = await getOwnMonth(ctx, month);
  const options = { today, trips: names, month };
  return (
    <>
      <PageHeader title="My expenses" description={<span className="inline-flex items-center gap-1.5"><Lock className="size-3.5 shrink-0" aria-hidden /> Only you can see this. It is never split with anyone.</span>}>
        <MonthStepper month={month} max={monthOf(today)} />
        <OwnExpenseDialog {...options} param="mine" trigger={<Button><Plus /> Add expense</Button>} />
      </PageHeader>

      {(total > 0 || houseShare > 0) && (
        <FigureStrip>
          <Figure label="My own spending" value={formatPaise(total)} hint={before > 0 ? `${formatPaise(before)} in ${formatMonth(shiftMonth(month, -1))}` : undefined} />
          <Figure label="My share of the house" value={formatPaise(houseShare)} hint="From shared expenses" />
          <Figure label="Both together" value={formatPaise(total + houseShare)} />
        </FigureStrip>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-5">
        <Panel className="lg:col-span-3" title={formatMonth(month)} flush>
          {expenses.length ? (
            <Days expenses={expenses} {...options} />
          ) : (
            <EmptyState icon={Wallet} title={`Nothing of your own in ${formatMonth(month)}`}>Add autos, petrol, trips, eating out or anything else you pay for yourself. You can choose an earlier date too.</EmptyState>
          )}
        </Panel>
        <div className="space-y-5 lg:col-span-2">
          {kinds.length > 0 && <Panel title="What it went on"><Kinds rows={kinds} /></Panel>}
          {trips.length > 0 && (
            <Panel title="Trips" description="Everything each one cost" flush>
              <ul className="divide-y">
                {trips.map((t) => (
                  <li key={t.name}>
                    <Link href={`/my-expenses?trip=${encodeURIComponent(t.name)}`} className="flex items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5">
                      <IconTile icon={Plane} hue="blue" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{t.name}</span>
                        <span className="block text-[0.82rem] text-muted-foreground">{between(t.from, t.to)}</span>
                      </span>
                      <span className="font-medium tabular-nums">{formatPaise(t.total)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

const Kinds = ({ rows }: { rows: { kind: OwnExpenseDTO["kind"]; amount: number }[] }) => (
  <BarList rows={rows.map(({ kind, amount }) => ({ name: OWN_KINDS[kind], amount, value: formatPaise(amount), ...categoryStyle(kind) }))} />
);

/** Expenses under the day they were paid, the latest first. */
function Days({ expenses, ...options }: { expenses: OwnExpenseDTO[]; today: string; trips: string[]; month?: string; trip?: string }) {
  const days = Map.groupBy(expenses, (e) => e.date);
  return [...days].map(([date, rows]) => (
    <section key={date} className="border-b last:border-b-0">
      <div className="flex justify-between bg-muted/60 px-4 py-1.5 text-[0.8rem] text-muted-foreground sm:px-5">
        <h3>{dayLabel(date, options.today)}</h3>
        {rows.length > 1 && <span className="tabular-nums">{formatPaise(rows.reduce((sum, e) => sum + e.amount, 0))}</span>}
      </div>
      <ul className="divide-y">{rows.map((e) => <li key={e.id}><OwnExpenseRow expense={e} {...options} /></li>)}</ul>
    </section>
  ));
}
