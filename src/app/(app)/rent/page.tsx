import type { Metadata } from "next";
import Link from "next/link";
import { Check, FileText, KeyRound, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { ContactButtons } from "@/components/app/contact-buttons";
import { EmptyState, Figure, FigureStrip, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { diffDays, formatDate, formatMonth, monthOf, relativeDay, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { undoBillPayment, voidDeposit } from "@/server/actions/money";
import { requirePageCtx } from "@/server/context";
import { listBills } from "@/server/services/bills";
import { listRentRecords, rentYear, type RentMonth } from "@/server/services/rent";
import { PayBillDialog } from "../bills/bill-dialogs";
import { DepositDialog, EndRentDialog, RentDialog } from "./rent-dialogs";

export const metadata: Metadata = { title: "Rent" };

export default async function RentPage() {
  const ctx = await requirePageCtx();
  const today = todayISO();
  const [records, pending, paid, year] = await Promise.all([
    listRentRecords(ctx),
    listBills(ctx, { status: "PENDING", type: "RENT" }, today),
    listBills(ctx, { status: "PAID", type: "RENT" }, today),
    rentYear(ctx, today),
  ]);
  const current = records.find((r) => r.active);
  const people = { members: ctx.members, me: ctx.memberId, today };
  const next = pending[0];
  const daysLeft = current?.endDate ? diffDays(today, current.endDate) : null;
  const ending = daysLeft !== null && daysLeft <= 60;

  return (
    <>
      <PageHeader title="Rent" description="Your agreement, monthly payments and security deposit.">
        {current ? (
          <>
            {ctx.role === "ADMIN" && <EndRentDialog id={current.id} today={today} trigger={<Button variant="ghost">End agreement</Button>} />}
            <RentDialog rent={current} today={today} trigger={<Button variant="outline">Edit agreement</Button>} />
          </>
        ) : (
          <RentDialog today={today} param="rent" trigger={<Button><Plus /> Set up rent</Button>} />
        )}
      </PageHeader>

      {!current && records.length === 0 && (
        <Panel>
          <EmptyState icon={KeyRound} title="Rent is not set up yet">Add your agreement once. HomeSync then adds each month’s rent and reminds you before it is due.</EmptyState>
        </Panel>
      )}

      {current && (
        <>
          <FigureStrip>
            <Figure label="Monthly rent" value={formatPaise(current.monthlyRent)} hint={current.propertyName} />
            <Figure
              label={next?.overdue ? "Overdue since" : "Next due"}
              value={next ? formatDate(next.dueDate) : "Up to date"}
              hint={next ? relativeDay(next.dueDate, today) : undefined}
              tone={next?.overdue ? "bad" : undefined}
            />
            <Figure label="Deposit with landlord" value={formatPaise(current.depositHeld)} />
            <Figure label="Agreement" value={current.endDate ? `Until ${formatDate(current.endDate)}` : "No end date"} hint={ending ? (daysLeft < 0 ? "It has ended. Renew it here." : `Ends ${relativeDay(current.endDate!, today)}`) : `From ${formatDate(current.startDate)}`} tone={ending ? "warn" : undefined} />
          </FigureStrip>
          {(current.landlordName || current.landlordContact || current.documents.length > 0 || current.notes) && (
            <Panel title="Agreement details">
              <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[auto_1fr] [&_dt]:text-muted-foreground">
                {current.landlordName && (<><dt>Landlord</dt><dd className="flex flex-wrap items-center gap-3"><span>{[current.landlordName, current.landlordContact].filter(Boolean).join(", ")}</span><ContactButtons name={current.landlordName} phone={current.landlordContact} /></dd></>)}
                {current.notes && (<><dt>Notes</dt><dd className="whitespace-pre-wrap">{current.notes}</dd></>)}
                {current.documents.length > 0 && (
                  <>
                    <dt>Documents</dt>
                    <dd className="space-y-1">
                      {current.documents.map((d) => (
                        <a key={d.id} href={`/api/files/${d.versionId}`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-primary hover:underline"><FileText className="size-4" aria-hidden />{d.name}</a>
                      ))}
                    </dd>
                  </>
                )}
              </dl>
            </Panel>
          )}
        </>
      )}

      {pending.length > 0 && (
        <Panel title="To pay" flush>
          <ul className="divide-y">
            {pending.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Due {formatDate(b.dueDate)}</p>
                  <p className="text-[0.82rem] text-muted-foreground">{relativeDay(b.dueDate, today)}</p>
                </div>
                {b.overdue && <Pill tone="bad">Overdue</Pill>}
                <p className="font-semibold tabular-nums">{formatPaise(b.amount)}</p>
                <PayBillDialog bill={b} {...people} trigger={<Button size="sm">Pay</Button>} />
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {year.some((m) => m.state !== "NONE") && <RentYear year={year} today={today} />}

      {records.map((r) => (
        <Panel
          key={r.id}
          flush
          title={r.active ? "Security deposit" : `Security deposit: ${r.propertyName}`}
          description={`${formatPaise(r.depositHeld)} with the landlord`}
          action={<DepositDialog rentRecordId={r.id} {...people} trigger={<Button size="sm" variant="outline">Record</Button>} />}
        >
          {r.deposits.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">No deposit recorded.</p>
          ) : (
            <ul className="divide-y">
              {r.deposits.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{d.direction === "PAID" ? `Paid by ${d.member}` : `Refunded to ${d.member}`}</p>
                    <p className="truncate text-[0.82rem] text-muted-foreground">{[formatDate(d.date), d.notes].filter(Boolean).join(" · ")}</p>
                  </div>
                  <p className="font-semibold tabular-nums">{d.direction === "PAID" ? "" : "−"}{formatPaise(d.amount)}</p>
                  <ActionButton size="icon-sm" variant="ghost" aria-label="Remove deposit entry" action={voidDeposit} input={{ id: d.id }} successMessage="Deposit entry removed" confirm={{ title: "Remove this entry?", body: "The deposit total will be recalculated.", label: "Remove entry" }}>
                    <Trash2 />
                  </ActionButton>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ))}

      {paid.length > 0 && (
        <Panel title="Payment history" flush>
          <ul className="divide-y">
            {paid.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-medium">Due {formatDate(b.dueDate)}</p>
                  <p className="text-[0.82rem] text-muted-foreground">Paid {formatDate(b.paidDate)} by {b.paidBy}</p>
                </div>
                {b.paidDate! > b.dueDate && <Pill tone="warn">Paid late</Pill>}
                <p className="font-semibold tabular-nums">{formatPaise(b.amount)}</p>
                <span className="flex gap-1">
                  <ActionButton size="sm" variant="ghost" action={undoBillPayment} input={{ id: b.id }} successMessage="Payment undone" confirm={{ title: "Undo this rent payment?", body: "It goes back to unpaid, and its expense is removed from balances.", label: "Undo payment" }}>Undo</ActionButton>
                  <Button asChild size="sm" variant="outline"><Link href={`/rent/receipt/${b.id}`}>Receipt</Link></Button>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

const MONTH_STYLE: Record<RentMonth["state"], string> = {
  PAID: "bg-tint-green text-ink-green",
  DUE: "bg-tint-blue text-ink-blue",
  OVERDUE: "bg-danger-soft text-danger-soft-foreground",
  NONE: "bg-muted text-muted-foreground",
};

/** Twelve months at a glance, so a missed one cannot hide in a list. */
function RentYear({ year, today }: { year: RentMonth[]; today: string }) {
  const paid = year.filter((m) => m.state === "PAID");
  return (
    <Panel title="Month by month" description={`${formatPaise(paid.reduce((sum, m) => sum + m.amount, 0))} paid in these 12 months`}>
      <ol className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-12">
        {year.map((m) => {
          const word = { PAID: m.late ? "Paid late" : "Paid", DUE: "Due", OVERDUE: "Overdue", NONE: "–" }[m.state];
          return (
            <li key={m.month} title={m.dueDate ? `Due ${formatDate(m.dueDate)}${m.paidDate ? `, paid ${formatDate(m.paidDate)}` : ""}` : undefined} className={cn("flex h-14 flex-col items-center justify-center rounded-lg border border-transparent text-center", MONTH_STYLE[m.state], m.month === monthOf(today) && "border-primary")}>
              <span className="text-[0.82rem] font-medium">{formatMonth(m.month).slice(0, 3)}{m.month.endsWith("-01") && <span className="font-normal"> ’{m.month.slice(2, 4)}</span>}</span>
              <span className="flex items-center gap-0.5 text-[0.7rem]">{m.state === "PAID" && <Check className="size-3" aria-hidden />}{word}</span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
