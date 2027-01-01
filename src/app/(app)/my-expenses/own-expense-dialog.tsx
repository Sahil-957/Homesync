"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { cn } from "cn";
import { categoryStyle } from "@/components/app/category-style";
import { TINT } from "@/components/app/hues";
import { IconTile } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { ActionForm, Field, useFieldError } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { DayInput, MoneyInput } from "@/components/forms/inputs";
import { Suggestions } from "@/components/forms/suggestions";
import { Input } from "@/components/ui/input";
import { OWN_KINDS } from "@/lib/constants";
import { monthOf } from "@/lib/dates";
import { formatPaise, paiseToInput } from "@/lib/money";
import { deleteOwnExpense, saveOwnExpense } from "@/server/actions/own";
import type { OwnExpenseDTO } from "@/server/services/own-expenses";

type Options = {
  today: string;
  /** Trips to choose from, the latest first. */
  trips: string[];
  /** The month being looked at, or nothing when looking at one trip. */
  month?: string;
  /** Filled in when adding from a trip. */
  trip?: string;
};
type Props = Options & { expense?: OwnExpenseDTO; trigger: ReactNode; param?: string };

export function OwnExpenseDialog({ trigger, param, ...props }: Props) {
  return (
    <FormDialog title={props.expense ? "Edit my expense" : "Add my expense"} description="Only you can see this." trigger={trigger} param={param}>
      {(close) => <OwnExpenseForm {...props} close={close} />}
    </FormDialog>
  );
}

function OwnExpenseForm({ today, trips, month, trip: startTrip, expense, close }: Omit<Props, "trigger" | "param"> & { close: () => void }) {
  const router = useRouter();
  const [trip, setTrip] = useState(expense?.trip ?? startTrip ?? "");
  return (
    <ActionForm
      action={saveOwnExpense}
      submitLabel="Save"
      successMessage={expense ? "Changes saved" : "Saved to My expenses"}
      onSuccess={(saved) => {
        close();
        // Shows the month it was saved in, so an older expense does not seem to vanish.
        if (month && saved.month !== month) router.push(saved.month === monthOf(today) ? "/my-expenses" : `/my-expenses?month=${saved.month}`);
      }}
      onCancel={close}
      footer={
        expense && (
          <ActionButton type="button" variant="ghost" action={deleteOwnExpense} input={{ id: expense.id }} successMessage="Expense deleted" onSuccess={close} confirm={{ title: "Delete this expense?", body: "It is deleted for good and cannot be brought back.", label: "Delete" }}>
            <Trash2 /> Delete
          </ActionButton>
        )
      }
    >
      {expense && <input type="hidden" name="id" value={expense.id} />}
      <Field name="amount" label="Amount">
        <MoneyInput name="amount" defaultValue={paiseToInput(expense?.amount)} autoFocus={!expense} />
      </Field>
      <KindChoice defaultValue={expense?.kind ?? (startTrip ? "TRIP" : undefined)} />
      <Field name="date" label="Date"><DayInput name="date" today={today} defaultValue={expense?.date} /></Field>
      <Field name="note" label="Note" optional>
        <Input name="note" defaultValue={expense?.note ?? ""} placeholder="Auto to the office" maxLength={120} />
      </Field>
      <div className="space-y-2">
        <Field name="trip" label="Part of a trip?" optional hint="Give the trip a name, and all its costs are added up together.">
          <Input name="trip" value={trip} onChange={(e) => setTrip(e.target.value)} placeholder="Goa" autoComplete="off" maxLength={60} />
        </Field>
        <Suggestions label="Your trips" items={trips.filter((t) => t.toLowerCase() !== trip.trim().toLowerCase()).slice(0, 4)} onPick={setTrip} />
      </div>
    </ActionForm>
  );
}

const KINDS = Object.entries(OWN_KINDS) as [OwnExpenseDTO["kind"], string][];

function KindChoice({ defaultValue }: { defaultValue?: OwnExpenseDTO["kind"] }) {
  const [kind, setKind] = useState(defaultValue);
  const error = useFieldError("kind");
  return (
    <fieldset>
      <legend className="mb-2 text-[0.82rem] font-medium">What was it for?</legend>
      <input type="hidden" name="kind" value={kind ?? ""} />
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What was it for?">
        {KINDS.map(([value, label]) => {
          const { icon: Icon, hue } = categoryStyle(value);
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              onClick={() => setKind(value)}
              className={cn("inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-[0.84rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9", kind === value ? ["border-transparent", TINT[hue]] : "bg-card text-secondary-foreground hover:bg-muted")}
            >
              <Icon className={cn("size-4", kind !== value && "text-muted-foreground")} aria-hidden /> {label}
            </button>
          );
        })}
      </div>
      {error && <p className="mt-1.5 text-[0.78rem] text-destructive">{error}</p>}
    </fieldset>
  );
}

export function OwnExpenseRow({ expense: e, ...options }: Options & { expense: OwnExpenseDTO }) {
  const label = OWN_KINDS[e.kind];
  const about = [e.note && label, options.month && e.trip].filter(Boolean).join(" · ");
  return (
    <OwnExpenseDialog
      {...options}
      expense={e}
      trigger={
        <button type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5">
          <IconTile {...categoryStyle(e.kind)} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-medium">{e.note ?? label}</span>
            {about && <span className="block truncate text-[0.82rem] text-muted-foreground">{about}</span>}
          </span>
          <span className="shrink-0 font-semibold tabular-nums">{formatPaise(e.amount)}</span>
        </button>
      }
    />
  );
}
