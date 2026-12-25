"use client";

import type { ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { MemberSelect, MoneyInput, PaymentSelect, type Member } from "@/components/forms/inputs";
import { Input } from "@/components/ui/input";
import { paiseToInput } from "@/lib/money";
import { createSettlement } from "@/server/actions/money";

type Props = {
  members: Member[];
  today: string;
  from?: string;
  to?: string;
  amount?: number;
  trigger: ReactNode;
};

export function SettlementDialog({ members, today, from, to, amount, trigger }: Props) {
  const people = members.filter((m) => m.active);
  return (
    <FormDialog title="Record a settlement" description="Money paid from one person to another. It clears what is owed and never counts as spending." trigger={trigger}>
      {(close) => (
        <ActionForm
          action={createSettlement}
          submitLabel="Record settlement"
          successMessage="Settlement recorded"
          onSuccess={close}
          onCancel={close}
          confirmable={{ OVER_SETTLEMENT: { field: "allowExcess", title: "This is more than what is owed", confirmLabel: "Record it anyway" } }}
        >
          <FieldRow>
            <Field name="fromId" label="Who paid?">
              <MemberSelect name="fromId" members={members} defaultValue={from ?? people[1]?.id} />
            </Field>
            <Field name="toId" label="Who received it?">
              <MemberSelect name="toId" members={members} defaultValue={to ?? people[0]?.id} />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="amount" label="Amount">
              <MoneyInput name="amount" defaultValue={paiseToInput(amount)} />
            </Field>
            <Field name="date" label="Date">
              <Input name="date" type="date" defaultValue={today} />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="paymentMethod" label="Payment method">
              <PaymentSelect name="paymentMethod" />
            </Field>
            <Field name="reference" label="Reference" optional>
              <Input name="reference" placeholder="UPI reference number" />
            </Field>
          </FieldRow>
          <Field name="notes" label="Notes" optional>
            <Input name="notes" />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}
