"use client";

import Link from "next/link";
import { ExternalLink, Paperclip, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { categoryStyle } from "@/components/app/category-style";
import { IconTile, PersonDot, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { FormDialog } from "@/components/forms/form-dialog";
import type { Member } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { EXPENSE_SOURCES, PAYMENT_METHODS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { restoreExpense, voidExpense } from "@/server/actions/money";
import type { ExpenseDTO } from "@/server/services/expenses";
import { ExpenseDialog } from "./expense-dialog";

type Props = { expense: ExpenseDTO; members: Member[]; me: string; today: string; categories: { id: string; name: string }[] };

export function ExpenseRow({ expense: e, ...options }: Props) {
  return (
    <FormDialog
      title={e.title}
      trigger={
        <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5">
          <IconTile {...categoryStyle(e.category.systemKey)} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="line-clamp-2 font-medium sm:line-clamp-1">{e.title}</span>
              {e.attachments.length > 0 && <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-label="Has a receipt" />}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[0.82rem] text-muted-foreground">
              <PersonDot members={options.members} id={e.paidBy.id} />
              <span className="truncate">{e.paidBy.name} paid · {e.category.name}{e.scope === "INDIVIDUAL" && <span className="sm:hidden"> · Personal</span>}</span>
            </span>
          </span>
          {e.scope === "INDIVIDUAL" && <Pill className="hidden sm:inline-flex">Personal</Pill>}
          <span className="shrink-0 text-right">
            <span className="block font-semibold tabular-nums">{formatPaise(e.amount)}</span>
            <span className="mt-0.5 block text-[0.8rem] text-muted-foreground tabular-nums">{formatDate(e.date)}</span>
          </span>
        </button>
      }
    >
      {(close) => (
        <>
          <div className="space-y-4 overflow-y-auto px-5 py-4">
            <div className="flex items-baseline justify-between">
              <p className="text-2xl font-semibold tracking-tight tabular-nums">{formatPaise(e.amount)}</p>
              <p className="text-muted-foreground">{formatDate(e.date)}</p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm [&_dt]:text-muted-foreground">
              <dt>Paid by</dt>
              <dd>
                {e.paidBy.name}, {PAYMENT_METHODS[e.paymentMethod]}
              </dd>
              <dt>Category</dt>
              <dd>{e.category.name}</dd>
              <dt>Recorded from</dt>
              <dd>
                {e.sourceHref ? (
                  <Link href={e.sourceHref} onClick={close} className="inline-flex items-center gap-1 text-primary hover:underline">
                    {EXPENSE_SOURCES[e.source]} <ExternalLink className="size-3.5" aria-hidden />
                  </Link>
                ) : (
                  EXPENSE_SOURCES[e.source]
                )}
              </dd>
              {e.description && (
                <>
                  <dt>Notes</dt>
                  <dd className="whitespace-pre-wrap">{e.description}</dd>
                </>
              )}
              {e.voidReason && (
                <>
                  <dt>Removed because</dt>
                  <dd>{e.voidReason}</dd>
                </>
              )}
            </dl>
            <div>
              <h3 className="mb-1.5 text-[0.82rem] font-medium">{e.scope === "INDIVIDUAL" ? "Personal expense for" : "Shared by"}</h3>
              <ul className="divide-y rounded-lg border">
                {e.splits.map((s) => (
                  <li key={s.memberId} className="flex justify-between px-3 py-2">
                    <span>
                      {s.name}
                      {s.percentage && <span className="text-muted-foreground"> · {Number(s.percentage)}%</span>}
                    </span>
                    <span className="tabular-nums">{formatPaise(s.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
            {e.attachments.map((a) => (
              <a key={a.id} href={`/api/files/${a.versionId}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-primary hover:underline">
                <Paperclip className="size-4" aria-hidden /> {a.name}
              </a>
            ))}
          </div>
          <div className="flex justify-end gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {e.voided ? (
              e.source === "MANUAL" && (
                <ActionButton action={restoreExpense} input={{ id: e.id }} successMessage="Expense restored">
                  <RotateCcw /> Restore
                </ActionButton>
              )
            ) : (
              <>
                {e.source === "MANUAL" && (
                  <ActionButton
                    variant="ghost"
                    action={voidExpense}
                    input={{ id: e.id }}
                    successMessage="Expense removed"
                    confirm={{
                      title: "Remove this expense?",
                      body: "Balances and reports will stop counting it. It stays in the Removed list, where you can restore it.",
                      label: "Remove expense",
                    }}
                  >
                    <Trash2 /> Remove
                  </ActionButton>
                )}
                <ExpenseDialog
                  {...options}
                  expense={e}
                  trigger={
                    <Button variant="outline">
                      <Pencil /> Edit
                    </Button>
                  }
                />
              </>
            )}
          </div>
        </>
      )}
    </FormDialog>
  );
}
