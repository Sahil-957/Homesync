import { Paperclip, Pencil, Repeat, Undo2 } from "lucide-react";
import { categoryStyle } from "@/components/app/category-style";
import { IconTile, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import type { Member } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { BILL_TYPES, PAYMENT_METHODS } from "@/lib/constants";
import { diffDays, formatDate, relativeDay } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { formatUnits } from "@/lib/units";
import { cancelBill, reopenBill, undoBillPayment } from "@/server/actions/money";
import type { BillDTO } from "@/server/services/bills";
import { BillDialog, PayBillDialog, type NotedMeter } from "./bill-dialogs";

type Props = { bill: BillDTO; members: Member[]; me: string; today: string; lastReading: number | null; noted: NotedMeter };

export function BillRow({ bill: b, members, me, today, lastReading, noted }: Props) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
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
          {b.reading && ` · ${formatUnits(b.reading.units)} units`}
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
            <BillDialog bill={b} today={today} lastReading={lastReading} noted={noted} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Edit ${b.title}`}><Pencil /></Button>} />
            <PayBillDialog bill={b} members={members} me={me} today={today} trigger={<Button size="sm" variant={b.overdue || diffDays(today, b.dueDate) <= 7 ? "default" : "outline"}>Pay</Button>} />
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
  );
}
