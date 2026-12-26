import type { Metadata } from "next";
import Link from "next/link";
import { Paperclip, Pencil, Plus, ReceiptText, Repeat, Undo2 } from "lucide-react";
import { categoryStyle } from "@/components/app/category-style";
import { EmptyState, FigureStrip, Figure, IconTile, LinkTabs, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { BILL_TYPES, FREQUENCIES, PAYMENT_METHODS } from "@/lib/constants";
import { addDays, diffDays, formatDate, formatMonth, relativeDay, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { oneOf, type SearchParams } from "@/lib/search-params";
import { cancelBill, reopenBill, setScheduleActive, undoBillPayment } from "@/server/actions/money";
import { requirePageCtx } from "@/server/context";
import { lastMeterReading, listBills, listSchedules, type BillDTO } from "@/server/services/bills";
import { listCategories } from "@/server/services/households";
import { listSalaryDue } from "@/server/services/staff";
import { BillDialog, PayBillDialog, ScheduleDialog } from "./bill-dialogs";

export const metadata: Metadata = { title: "Bills" };

const VIEWS = ["due", "paid", "skipped", "recurring"] as const;
const total = (bills: BillDTO[]) => bills.reduce((sum, b) => sum + b.amount, 0);

export default async function BillsPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const view = oneOf(params.view, VIEWS, "due");
  const today = todayISO();
  const [pending, listed, schedules, categories, reading, salaries] = await Promise.all([
    listBills(ctx, { status: "PENDING" }, today),
    view === "paid" ? listBills(ctx, { status: "PAID" }, today) : view === "skipped" ? listBills(ctx, { status: "CANCELLED" }, today) : [],
    listSchedules(ctx),
    listCategories(ctx.householdId, "EXPENSE"),
    lastMeterReading(ctx),
    listSalaryDue(ctx, today),
  ]);
  const overdue = pending.filter((b) => b.overdue);
  const week = pending.filter((b) => !b.overdue && b.dueDate <= addDays(today, 7));
  const people = { members: ctx.members, me: ctx.memberId, today };
  const bills = view === "due" ? pending : listed;

  return (
    <>
      <PageHeader title="Bills" description="Electricity, water, internet, gas and anything else that needs paying.">
        <ScheduleDialog categories={categories} today={today} trigger={<Button variant="outline"><Repeat /> Recurring bill</Button>} />
        <BillDialog today={today} lastReading={reading} param="bill" trigger={<Button><Plus /> Add bill</Button>} />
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
              {bills.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                  <IconTile {...categoryStyle(b.type)} />
                  <div className="min-w-0 flex-1 basis-32 sm:basis-52">
                    <p className="flex items-center gap-1.5 font-medium">
                      <span className="truncate">{b.title}</span>
                      {b.recurring && <Repeat className="size-3.5 shrink-0 text-muted-foreground" aria-label="Recurring" />}
                      {b.documents.map((d) => (
                        <a key={d.id} href={`/api/files/${d.versionId}`} target="_blank" rel="noreferrer" aria-label={`Open ${d.name}`} className="text-primary"><Paperclip className="size-3.5" /></a>
                      ))}
                    </p>
                    <p className="text-[0.82rem] text-muted-foreground">
                      {b.status === "PAID"
                        ? `Paid ${formatDate(b.paidDate)} by ${b.paidBy}${b.paymentMethod ? `, ${PAYMENT_METHODS[b.paymentMethod]}` : ""}`
                        : `${BILL_TYPES[b.type]}, due ${formatDate(b.dueDate)}${b.status === "PENDING" ? `, ${relativeDay(b.dueDate, today)}` : ""}`}
                      {b.reading && ` · ${b.reading.units / 100} units`}
                    </p>
                  </div>
                  {b.overdue && <Pill tone="bad" className="order-last sm:order-none">Overdue</Pill>}
                  <p className="text-right font-semibold tabular-nums">
                    {formatPaise(b.amount)}
                    {b.estimated && b.status !== "PAID" && <span className="block text-[0.75rem] font-normal text-muted-foreground">estimate</span>}
                  </p>
                  <div className="order-last ml-auto flex items-center gap-1 sm:order-none sm:ml-0">
                    {b.status === "PENDING" && (
                      <>
                        <ActionButton size="sm" variant="ghost" action={cancelBill} input={{ id: b.id }} successMessage="Bill skipped" confirm={{ title: `Skip ${b.title}?`, body: `The bill due ${formatDate(b.dueDate)} moves to Skipped and stops sending reminders. You can reopen it.`, label: "Skip bill" }}>
                          Skip
                        </ActionButton>
                        <BillDialog bill={b} today={today} lastReading={reading} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Edit ${b.title}`}><Pencil /></Button>} />
                        <PayBillDialog bill={b} {...people} trigger={<Button size="sm" variant={b.overdue || diffDays(today, b.dueDate) <= 7 ? "default" : "outline"}>Pay</Button>} />
                      </>
                    )}
                    {b.status === "PAID" && (
                      <ActionButton size="sm" variant="ghost" action={undoBillPayment} input={{ id: b.id }} successMessage="Payment undone" confirm={{ title: "Undo this payment?", body: `${b.title} goes back to unpaid, and its ${formatPaise(b.amount)} expense is removed from balances.`, label: "Undo payment" }}>
                        <Undo2 /> Undo
                      </ActionButton>
                    )}
                    {b.status === "CANCELLED" && <ActionButton size="sm" variant="outline" action={reopenBill} input={{ id: b.id }} successMessage="Bill reopened">Reopen</ActionButton>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </>
  );
}
