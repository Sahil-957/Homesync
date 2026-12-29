import type { Metadata } from "next";
import Link from "next/link";
import { Plus, ReceiptText, Repeat } from "lucide-react";
import { categoryStyle } from "@/components/app/category-style";
import { EmptyState, FigureStrip, Figure, IconTile, LinkTabs, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { FREQUENCIES } from "@/lib/constants";
import { addDays, formatDate, formatMonth, relativeDay, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { oneOf, type SearchParams } from "@/lib/search-params";
import { setScheduleActive } from "@/server/actions/money";
import { requirePageCtx } from "@/server/context";
import { lastMeterReading, lastNotedMeter, listBills, listSchedules, type BillDTO } from "@/server/services/bills";
import { listCategories } from "@/server/services/households";
import { listSalaryDue } from "@/server/services/staff";
import { BillDialog, ScheduleDialog } from "./bill-dialogs";
import { BillRow } from "./bill-row";

export const metadata: Metadata = { title: "Bills" };

const VIEWS = ["due", "paid", "skipped", "recurring"] as const;
const total = (bills: BillDTO[]) => bills.reduce((sum, b) => sum + b.amount, 0);

export default async function BillsPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const view = oneOf(params.view, VIEWS, "due");
  const today = todayISO();
  const [pending, listed, schedules, categories, reading, noted, salaries] = await Promise.all([
    listBills(ctx, { status: "PENDING" }, today),
    view === "paid" ? listBills(ctx, { status: "PAID" }, today) : view === "skipped" ? listBills(ctx, { status: "CANCELLED" }, today) : [],
    listSchedules(ctx),
    listCategories(ctx.householdId, "EXPENSE"),
    lastMeterReading(ctx),
    lastNotedMeter(ctx),
    listSalaryDue(ctx, today),
  ]);
  const overdue = pending.filter((b) => b.overdue);
  const week = pending.filter((b) => !b.overdue && b.dueDate <= addDays(today, 7));
  const people = { members: ctx.members, me: ctx.memberId, today };
  const bills = view === "due" ? pending : listed;

  return (
    <>
      <PageHeader title="Bills" description="Electricity, water, internet, gas and anything else that needs paying.">
        <ScheduleDialog categories={categories} today={today} param="schedule" trigger={<Button variant="outline"><Repeat /> Recurring bill</Button>} />
        <BillDialog today={today} lastReading={reading} noted={noted} param="bill" trigger={<Button><Plus /> Add bill</Button>} />
      </PageHeader>

      <FigureStrip>
        <Figure label="Overdue" value={formatPaise(total(overdue))} hint={overdue.length ? `${overdue.length} ${overdue.length === 1 ? "bill" : "bills"}` : "Nothing overdue"} tone={overdue.length ? "bad" : undefined} />
        <Figure label="Due in 7 days" value={formatPaise(total(week))} hint={`${week.length} ${week.length === 1 ? "bill" : "bills"}`} />
        <Figure label="All unpaid" value={formatPaise(total(pending))} hint={`${pending.length} ${pending.length === 1 ? "bill" : "bills"}`} />
      </FigureStrip>

      <LinkTabs
        current={view}
        tabs={[
          { value: "due", label: "To pay", href: "/bills", count: pending.length },
          { value: "paid", label: "Paid", href: "/bills?view=paid" },
          { value: "skipped", label: "Skipped", href: "/bills?view=skipped" },
          { value: "recurring", label: "Recurring", href: "/bills?view=recurring", count: schedules.filter((s) => s.active).length },
        ]}
      />

      {view === "due" && salaries.length > 0 && (
        <Panel flush>
          <ul className="divide-y">
            {salaries.map((s) => (
              <li key={`${s.staffId}${s.month}`} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <IconTile {...categoryStyle("SALARY")} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 font-medium sm:line-clamp-1">{s.name}’s salary, {formatMonth(s.month)}</p>
                  <p className="text-[0.82rem] text-muted-foreground">Due {formatDate(s.dueDate)}, {relativeDay(s.dueDate, today)}</p>
                </div>
                {s.dueDate < today && <Pill tone="bad" className="hidden sm:inline-flex">Overdue</Pill>}
                <p className="font-semibold tabular-nums">{formatPaise(s.outstanding)}</p>
                <Button asChild size="sm" variant="outline"><Link href={`/maid?staff=${s.staffId}&month=${s.month}`}>Open</Link></Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {view === "recurring" ? (
        <Panel flush>
          {schedules.length === 0 ? (
            <EmptyState icon={Repeat} title="No recurring bills yet">Set up Wi-Fi, electricity or a subscription once, and each bill will appear before it is due.</EmptyState>
          ) : (
            <ul className="divide-y">
              {schedules.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                  <IconTile {...categoryStyle(s.isRent ? "RENT" : s.type)} />
                  <div className="min-w-0 flex-1 basis-44 sm:basis-52">
                    <p className="truncate font-medium">{s.name}</p>
                    <p className="truncate text-[0.82rem] text-muted-foreground">
                      {[FREQUENCIES[s.frequency], s.provider, s.accountNumber, `from ${formatDate(s.firstDueDate)}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {!s.active && <Pill>Paused</Pill>}
                  <p className="font-semibold tabular-nums">about {formatPaise(s.estimatedAmount)}</p>
                  {s.isRent ? (
                    <Button asChild size="sm" variant="outline"><Link href="/rent">Open rent</Link></Button>
                  ) : (
                    <div className="flex gap-1">
                      <ActionButton size="sm" variant="ghost" action={setScheduleActive} input={{ id: s.id, active: !s.active }} successMessage={s.active ? "Paused. No new bills will be added." : "Resumed"}>
                        {s.active ? "Pause" : "Resume"}
                      </ActionButton>
                      <ScheduleDialog schedule={s} categories={categories} today={today} trigger={<Button size="sm" variant="outline">Edit</Button>} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : (
        <Panel flush>
          {bills.length === 0 ? (
            <EmptyState icon={ReceiptText} title={view === "due" ? "Nothing to pay" : view === "paid" ? "No paid bills yet" : "No skipped bills"}>
              {view === "due" && "New bills appear here when you add them, or when a recurring bill comes up."}
            </EmptyState>
          ) : (
            <ul className="divide-y">
              {bills.map((b) => <BillRow key={b.id} bill={b} {...people} lastReading={reading} noted={noted} />)}
            </ul>
          )}
        </Panel>
      )}
    </>
  );
}
