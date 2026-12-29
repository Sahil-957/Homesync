import type { Metadata } from "next";
import Link from "next/link";
import { Lock, LockOpen, Pencil, Phone, Plus, SlidersHorizontal, Trash2, UserRound } from "lucide-react";
import { cn } from "cn";
import { MonthStepper } from "@/components/app/filters";
import { EmptyState, LinkTabs, Notice, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { describeDay, formatDays, type AttendanceStatus } from "@/lib/attendance";
import { ATTENDANCE, PAYMENT_METHODS, VISITS, WEEKDAY_NAMES } from "@/lib/constants";
import { addDays, eachDay, formatDate, formatMonth, isMonth, isoWeekday, monthEnd, monthOf, monthStart, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pick, uuidParam, type SearchParams } from "@/lib/search-params";
import { removeDuty, setSalaryFinal, setStaffActive, voidSalaryPayment } from "@/server/actions/home";
import { requirePageCtx } from "@/server/context";
import { listDishIdeas, listMeals } from "@/server/services/meals";
import { getStaffMonth, listDuties, listStaff, salaryHistory, type DutyDTO, type SalaryMonth, type StaffDTO } from "@/server/services/staff";
import { DutyDialog } from "./duty-dialog";
import { VisitPlan } from "./visit-plan";
import { AdjustDialog, DayDialog, PaySalaryDialog, StaffDialog } from "./staff-dialogs";

export const metadata: Metadata = { title: "Maid" };

const days = (n: number) => `${formatDays(n)} ${n > 0 && n <= 1 ? "day" : "days"}`;

export default async function MaidPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const today = todayISO();
  const people = await listStaff(ctx);
  const staff = people.find((p) => p.id === uuidParam(params.staff)) ?? people[0];

  if (!staff) {
    return (
      <>
        <PageHeader title="Maid" />
        <Panel>
          <EmptyState icon={UserRound} title="Add your maid’s details" action={<StaffDialog today={today} param="staff" trigger={<Button><Plus /> Add maid</Button>} />}>
            Then mark each visit with one tap, morning and evening, choose what should be cooked and send the list. HomeSync works out the salary by the rules you choose. They do not need an account.
          </EmptyState>
        </Panel>
      </>
    );
  }

  const thisMonth = monthOf(today);
  const joined = monthOf(staff.joiningDate);
  const asked = pick(params.month);
  const month = asked && isMonth(asked) && asked >= joined && asked <= thisMonth ? asked : thisMonth < joined ? joined : thisMonth;
  const planDate = pick(params.day) === "tomorrow" ? addDays(today, 1) : today;
  const [salary, history, meals, ideas, duties] = await Promise.all([
    getStaffMonth(ctx, staff.id, month),
    salaryHistory(ctx, staff.id),
    listMeals(ctx, planDate, planDate),
    listDishIdeas(ctx),
    listDuties(ctx, planDate, staff.id),
  ]);
  const todayMarks = salary.days.find((d) => d.date === today) ?? { MORNING: null, EVENING: null };
  // Attendance cannot be marked before the first day or once the month is closed.
  const canMark = today >= staff.joiningDate && (!staff.leavingDate || today <= staff.leavingDate) && !salary.finalized;
  const here = `/maid?staff=${staff.id}`;

  return (
    <>
      <PageHeader
        title={staff.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3">
            {formatPaise(staff.monthlySalary)} a month, since {formatDate(staff.joiningDate)}
            {staff.phone && <a href={`tel:${staff.phone}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Phone className="size-3.5" aria-hidden /> {staff.phone}</a>}
          </span>
        }
      >
        <StaffDialog today={today} trigger={<Button variant="ghost"><Plus /> Add person</Button>} />
        <StaffDialog staff={staff} today={today} trigger={<Button variant="outline"><Pencil /> Edit details</Button>} />
      </PageHeader>

      {people.length > 1 && <LinkTabs current={staff.id} tabs={people.map((p) => ({ value: p.id, label: p.active ? p.name : `${p.name} (inactive)`, href: `/maid?staff=${p.id}` }))} />}

      {staff.active && month === thisMonth && (
        <>
          <LinkTabs current={planDate === today ? "today" : "tomorrow"} tabs={[{ value: "today", label: "Today", href: here }, { value: "tomorrow", label: "Tomorrow", href: `${here}&day=tomorrow` }]} />
          {staff.weeklyOffDays.includes(isoWeekday(planDate)) && <Notice>{planDate === today ? "Today" : "Tomorrow"} is {staff.name}’s weekly day off.</Notice>}
          <VisitPlan staff={staff} date={planDate} today={today} marks={todayMarks} meals={meals} ideas={ideas} duties={duties} canMark={canMark} />
        </>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[1.15fr_1fr]">
        <AttendanceCalendar staff={staff} salary={salary} month={month} today={today} max={thisMonth} />
        <div className="space-y-5">
          <DutiesPanel staff={staff} duties={duties} />
          <SalaryPanel staff={staff} salary={salary} today={today} pay={<PaySalaryDialog staff={staff} salary={salary} members={ctx.members} me={ctx.memberId} today={today} trigger={<Button className="flex-1">Pay salary</Button>} />} />
          {salary.payments.length > 0 && (
            <Panel title="Payments" flush>
              <ul className="divide-y">
                {salary.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2.5 pr-2 pl-4 sm:pl-5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium tabular-nums">{formatPaise(p.amount)}</p>
                      <p className="truncate text-[0.82rem] text-muted-foreground">{[formatDate(p.date), p.by, PAYMENT_METHODS[p.paymentMethod], p.notes].filter(Boolean).join(" · ")}</p>
                    </div>
                    <ActionButton variant="ghost" size="icon-sm" aria-label="Remove payment" action={voidSalaryPayment} input={{ id: p.id }} successMessage="Payment removed" confirm={{ title: "Remove this payment?", body: "Its expense also stops counting. Both stay in the activity history.", label: "Remove payment" }}><Trash2 /></ActionButton>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>

      {history.length > 0 && (
        <Panel title="Salary history" flush>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 sm:pl-5">Month</TableHead>
                <TableHead className="text-right">Payable</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="pr-4 text-right sm:pr-5">Left</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((h) => (
                <TableRow key={h.month} className="tabular-nums">
                  <TableCell className="pl-4 sm:pl-5"><Link href={`/maid?staff=${staff.id}&month=${h.month}`} className="font-medium hover:underline">{formatMonth(h.month)}</Link></TableCell>
                  <TableCell className="text-right">{formatPaise(h.payable)}</TableCell>
                  <TableCell className="text-right">{formatPaise(h.paid)}</TableCell>
                  <TableCell className="pr-4 text-right sm:pr-5">{h.month === thisMonth && !h.finalized ? "In progress" : h.outstanding > 0 ? formatPaise(h.outstanding) : "Settled"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}

      <ActionButton
        variant="ghost"
        className="text-muted-foreground"
        action={setStaffActive}
        input={{ id: staff.id, active: !staff.active }}
        successMessage={staff.active ? "Deactivated" : "Active again"}
        confirm={staff.active ? { title: `Deactivate ${staff.name}?`, body: "Reminders stop. Attendance and salary history are kept, and you can reactivate at any time.", label: "Deactivate" } : undefined}
      >
        {staff.active ? `Deactivate ${staff.name}` : `Reactivate ${staff.name}`}
      </ActionButton>
    </>
  );
}

function DutiesPanel({ staff, duties }: { staff: StaffDTO; duties: DutyDTO[] }) {
  const taken = duties.map((d) => d.title);
  const when = (d: DutyDTO) => [staff.visitsPerDay > 1 && (d.visits.length > 1 ? "Morning and evening" : VISITS[d.visits[0]]), d.weekdays.length ? d.weekdays.map((n) => WEEKDAY_NAMES[n - 1].slice(0, 3)).join(", ") : "every day"].filter(Boolean).join(", ");
  return (
    <Panel title="Regular jobs" description="Besides cooking. They appear on each visit to tick off." flush action={<DutyDialog staffId={staff.id} visitsPerDay={staff.visitsPerDay} taken={taken} trigger={<Button size="sm" variant="outline"><Plus /> Add job</Button>} />}>
      {duties.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Add jobs such as washing dishes or sweeping.</p>
      ) : (
        <ul className="divide-y">
          {duties.map((d) => (
            <li key={d.id} className="flex items-center gap-1 py-2 pr-2 pl-4 sm:pl-5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{d.title}</p>
                <p className="truncate text-[0.82rem] text-muted-foreground">{when(d)}</p>
              </div>
              <DutyDialog staffId={staff.id} visitsPerDay={staff.visitsPerDay} duty={d} taken={taken} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Edit ${d.title}`}><Pencil /></Button>} />
              <ActionButton size="icon-sm" variant="ghost" aria-label={`Remove ${d.title}`} action={removeDuty} input={{ id: d.id }} successMessage="Job removed" confirm={{ title: `Remove “${d.title}”?`, body: "It no longer appears on new visits.", label: "Remove job" }}><Trash2 /></ActionButton>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const DAY_STYLE = {
  PRESENT: "bg-tint-green text-ink-green",
  ABSENT: "bg-danger-soft text-danger-soft-foreground",
  LEAVE: "bg-warning-soft text-warning-soft-foreground",
  HOLIDAY: "bg-secondary text-secondary-foreground",
};

function AttendanceCalendar({ staff, salary, month, today, max }: { staff: StaffDTO; salary: SalaryMonth; month: string; today: string; max: string }) {
  const byDate = new Map(salary.days.map((d) => [d.date, d]));
  const all = eachDay(monthStart(month), monthEnd(month));
  const b = salary.breakdown;
  return (
    <Panel title="Attendance" action={<MonthStepper month={month} max={max} />}>
      <div className="grid grid-cols-7 gap-1 text-center text-[0.75rem] text-muted-foreground" aria-hidden>
        {WEEKDAY_NAMES.map((name) => <span key={name} className="py-1">{name.slice(0, 3)}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {all.map((day, index) => {
          const entry = byDate.get(day);
          const off = staff.weeklyOffDays.includes(isoWeekday(day));
          const outside = day < staff.joiningDate || Boolean(staff.leavingDate && day > staff.leavingDate);
          // Both visits went the same way, so the day has one colour and one word. Otherwise each half shows its own.
          const whole = entry && entry.MORNING === entry.EVENING ? entry.MORNING : null;
          const split = entry && !whole ? [entry.MORNING, entry.EVENING] : null;
          const state = whole ? ATTENDANCE[whole] : off ? "Day off" : "";
          const cell = (
            <button
              type="button"
              disabled={outside || salary.finalized}
              aria-label={`${formatDate(day)}, ${entry ? describeDay(entry) : state || "not marked"}${entry?.notes ? `. ${entry.notes}` : ""}`}
              title={entry?.notes ?? undefined}
              style={index === 0 ? { gridColumnStart: isoWeekday(day) } : undefined}
              className={cn(
                "relative flex h-13 w-full flex-col items-center justify-center rounded-lg border border-transparent text-sm tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:hover:border-primary/40 sm:h-14",
                whole ? DAY_STYLE[whole] : off && !split ? "bg-muted text-muted-foreground" : "border-border",
                outside && "opacity-35",
                day === today && "border-primary",
              )}
            >
              {split && <SplitDay statuses={split} />}
              <span className={cn("relative font-medium", day === today && "font-semibold")}>{Number(day.slice(8))}</span>
              <span className="text-[0.64rem] leading-tight sm:text-[0.7rem]">{split ? "\u00a0" : state || "\u00a0"}</span>
            </button>
          );
          return outside || salary.finalized ? <span key={day} className="contents">{cell}</span> : <DayDialog key={day} staffId={staff.id} day={day} marks={entry} visitsPerDay={staff.visitsPerDay} notes={entry?.notes ?? null} today={today} trigger={cell} />;
        })}
      </div>
      <p className="mt-4 text-[0.82rem] text-muted-foreground tabular-nums">
        {[`${formatDays(b.present)} present`, `${formatDays(b.absent)} absent`, `${formatDays(b.leave)} leave`, `${formatDays(b.holiday)} holiday`, b.unmarked > 0 && `${formatDays(b.unmarked)} not marked`].filter(Boolean).join(" · ")}
      </p>
      {(staff.visitsPerDay > 1 || salary.days.some((d) => d.MORNING !== d.EVENING)) && (
        <p className="mt-1 text-[0.82rem] text-muted-foreground">Counted in days. One visit is half a day. Where a day is split, morning is on the left and evening on the right.</p>
      )}
    </Panel>
  );
}

/** Two halves behind the date, each with the first letter of its status. */
function SplitDay({ statuses }: { statuses: (AttendanceStatus | null)[] }) {
  return (
    <span className="absolute inset-0 grid grid-cols-2 overflow-hidden rounded-[calc(var(--radius)-1px)]" aria-hidden>
      {statuses.map((status, i) => (
        <span key={i} className={cn("flex items-end justify-center pb-1.5 text-[0.64rem] leading-tight font-medium sm:pb-2 sm:text-[0.7rem]", status ? DAY_STYLE[status] : "text-muted-foreground")}>
          {status ? ATTENDANCE[status][0] : "–"}
        </span>
      ))}
    </span>
  );
}

function SalaryPanel({ staff, salary, today, pay }: { staff: StaffDTO; salary: SalaryMonth; today: string; pay: React.ReactNode }) {
  const b = salary.breakdown;
  const over = today >= monthEnd(salary.month);
  const row = "flex justify-between gap-3";
  return (
    <Panel
      title={`Salary for ${formatMonth(salary.month)}`}
      description={salary.finalized ? "Finalised. These figures no longer change." : over ? `Due ${formatDate(salary.dueDate)}` : "So far this month. It changes as you mark attendance."}
      action={salary.outstanding <= 0 && salary.paid > 0 ? <Pill tone="good">Paid</Pill> : over && salary.dueDate < today ? <Pill tone="bad">Overdue</Pill> : undefined}
    >
      <dl className="space-y-2 text-sm tabular-nums">
        <div className={row}><dt className="text-muted-foreground">{b.employedDays < b.daysInMonth ? `Salary for ${b.employedDays} of ${b.daysInMonth} days` : "Monthly salary"}</dt><dd>{formatPaise(b.basePaise)}</dd></div>
        {staff.deductionMode === "PER_DAY" && (
          <div className={row}><dt className="text-muted-foreground">{b.deductibleDays ? `${days(b.deductibleDays)} missed at ${formatPaise(b.perDayPaise)}` : `No deductions (${days(staff.paidLeavesAllowed)} paid off allowed)`}</dt><dd>{b.deductionPaise ? `−${formatPaise(b.deductionPaise)}` : formatPaise(0)}</dd></div>
        )}
        {b.adjustmentPaise !== 0 && (
          <div className={row}><dt className="text-muted-foreground">{salary.adjustmentReason ?? (b.adjustmentPaise > 0 ? "Bonus" : "Extra deduction")}</dt><dd>{b.adjustmentPaise > 0 ? "+" : "−"}{formatPaise(Math.abs(b.adjustmentPaise))}</dd></div>
        )}
        <div className={cn(row, "border-t pt-2 font-semibold")}><dt>Payable</dt><dd>{formatPaise(b.payablePaise)}</dd></div>
        <div className={row}><dt className="text-muted-foreground">Paid</dt><dd>{formatPaise(salary.paid)}</dd></div>
        <div className={cn(row, "text-base font-semibold")}><dt>Left to pay</dt><dd>{formatPaise(Math.max(0, salary.outstanding))}</dd></div>
      </dl>
      {b.unmarked > 0 && !salary.finalized && <div className="mt-3"><Notice>{days(b.unmarked)} not marked. Unmarked days are paid in full.</Notice></div>}
      <div className="mt-4 flex flex-wrap gap-2">
        {salary.outstanding > 0 && pay}
        {!salary.finalized && <AdjustDialog staff={staff} salary={salary} trigger={<Button variant="outline"><SlidersHorizontal /> Adjust</Button>} />}
        {over && (
          <ActionButton
            variant="outline"
            action={setSalaryFinal}
            input={{ staffId: staff.id, month: salary.month, final: !salary.finalized }}
            successMessage={salary.finalized ? "Month reopened" : "Month finalised"}
            confirm={salary.finalized ? { title: "Reopen this month?", body: "Attendance can be changed again, and the salary is recalculated with today’s rules.", label: "Reopen month" } : undefined}
          >
            {salary.finalized ? <><LockOpen /> Reopen</> : <><Lock /> Finalise</>}
          </ActionButton>
        )}
      </div>
    </Panel>
  );
}
