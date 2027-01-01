"use client";

import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { MemberSelect, MoneyInput, PaymentSelect, type Member } from "@/components/forms/inputs";
import { amountInPaise, SplitEditor } from "@/components/forms/split-editor";
import { Input } from "@/components/ui/input";
import { formatNeed } from "@/lib/kitchen";
import { recordBuy } from "@/server/actions/kitchen";
import type { NeedDTO } from "@/server/services/kitchen";

export function BuyForm({ needs, members, me, today, close }: { needs: NeedDTO[]; members: Member[]; me: string; today: string; close: () => void }) {
  const [amount, setAmount] = useState("");
  // Starts with what was ticked at the shop, or with everything when nothing was.
  const [left, setLeft] = useState(() => (needs.some((n) => n.checked) ? needs.filter((n) => !n.checked).map((n) => n.id) : []));
  const bought = needs.filter((n) => !left.includes(n.id));
  const several = members.filter((m) => m.active).length > 1;
  return (
    <ActionForm action={recordBuy} submitLabel="Save" successMessage={bought.length < needs.length ? "Saved. The rest stays on your list." : "Saved as one expense"} onSuccess={close} onCancel={close}>
      <input type="hidden" name="itemIds" value={JSON.stringify(bought.map((n) => n.id))} />
      {needs.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-[0.82rem] font-medium">Tap anything you did not get</legend>
          <div className="flex flex-wrap gap-1.5">
            {needs.map((n) => {
              const on = !left.includes(n.id);
              return (
                <button
                  key={n.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setLeft((ids) => (on ? [...ids, n.id] : ids.filter((id) => id !== n.id)))}
                  className={cn("inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-[0.84rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9", on ? "border-transparent bg-tint-green text-ink-green" : "bg-card text-muted-foreground line-through")}
                >
                  {on && <Check className="size-3.5" aria-hidden />} {n.name} <span className="font-normal">{formatNeed(n.quantity, n.unit)}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      <Field name="extra" label={needs.length ? "Anything else?" : "What did you buy?"} optional={needs.length > 0}>
        <Input name="extra" placeholder="Milk, eggs 12, onion 2 kg" autoComplete="off" maxLength={400} autoFocus={needs.length === 0} />
      </Field>
      <FieldRow>
        <Field name="amount" label="Total paid">
          <MoneyInput name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={needs.length > 0} />
        </Field>
        <Field name="paidById" label="Paid by">
          <MemberSelect name="paidById" members={members} defaultValue={me} />
        </Field>
      </FieldRow>
      <details className="group rounded-lg border px-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[0.84rem] font-medium outline-none focus-visible:underline md:min-h-9 [&::-webkit-details-marker]:hidden">
          <span className="flex-1">{several ? "Today, UPI, split equally" : "Today, paid by UPI"}</span>
          <span className="font-normal text-primary">Change</span>
          <ChevronDown className="size-4 text-muted-foreground group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-4 pt-2 pb-3">
          <FieldRow>
            <Field name="date" label="Bought on"><Input name="date" type="date" defaultValue={today} max={today} /></Field>
            <Field name="paymentMethod" label="Payment method"><PaymentSelect name="paymentMethod" /></Field>
          </FieldRow>
          <div className={cn(!several && "hidden")}><SplitEditor members={members} me={me} total={amountInPaise(amount)} /></div>
        </div>
      </details>
    </ActionForm>
  );
}
