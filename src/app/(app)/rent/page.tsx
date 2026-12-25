import type { Metadata } from "next";
import { FileText, KeyRound, Plus, Trash2 } from "lucide-react";
import { EmptyState, Figure, FigureStrip, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { formatDate, relativeDay, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { undoBillPayment, voidDeposit } from "@/server/actions/money";
import { requirePageCtx } from "@/server/context";
import { listBills } from "@/server/services/bills";
import { listRentRecords } from "@/server/services/rent";
import { PayBillDialog } from "../bills/bill-dialogs";
import { DepositDialog, EndRentDialog, RentDialog } from "./rent-dialogs";

export const metadata: Metadata = { title: "Rent" };

export default async function RentPage() {
  const ctx = await requirePageCtx();
  const today = todayISO();
  const [records, pending, paid] = await Promise.all([
    listRentRecords(ctx),
    listBills(ctx, { status: "PENDING", type: "RENT" }, today),
    listBills(ctx, { status: "PAID", type: "RENT" }, today),
  ]);
  const current = records.find((r) => r.active);
  const people = { members: ctx.members, me: ctx.memberId, today };
  const next = pending[0];

  return (
    <>
      <PageHeader title="Rent" description="Your agreement, monthly payments and security deposit.">
        {current ? (
          <>
            {ctx.role === "ADMIN" && <EndRentDialog id={current.id} today={today} trigger={<Button variant="ghost">End agreement</Button>} />}
            <RentDialog rent={current} today={today} trigger={<Button variant="outline">Edit agreement</Button>} />
          </>
        ) : (
          <RentDialog today={today} trigger={<Button><Plus /> Set up rent</Button>} />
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
            <Figure label="Agreement" value={current.endDate ? `Until ${formatDate(current.endDate)}` : "No end date"} hint={`From ${formatDate(current.startDate)}`} />
          </FigureStrip>
          {(current.landlordName || current.landlordContact || current.documents.length > 0 || current.notes) && (
            <Panel title="Agreement details">
              <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[auto_1fr] [&_dt]:text-muted-foreground">
                {current.landlordName && (<><dt>Landlord</dt><dd>{[current.landlordName, current.landlordContact].filter(Boolean).join(", ")}</dd></>)}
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
              <li key={b.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Due {formatDate(b.dueDate)}</p>
                  <p className="text-[0.82rem] text-muted-foreground">Paid {formatDate(b.paidDate)} by {b.paidBy}</p>
                </div>
                {b.paidDate! > b.dueDate && <Pill tone="warn">Paid late</Pill>}
                <p className="font-semibold tabular-nums">{formatPaise(b.amount)}</p>
                <ActionButton size="sm" variant="ghost" action={undoBillPayment} input={{ id: b.id }} successMessage="Payment undone" confirm={{ title: "Undo this rent payment?", body: "It goes back to unpaid, and its expense is removed from balances.", label: "Undo payment" }}>Undo</ActionButton>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
