"use client";

import { useState, type ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { FileInput, MemberSelect, MoneyInput, OptionSelect, PaymentSelect, type Member } from "@/components/forms/inputs";
import { namedOptions } from "@/components/forms/options";
import { amountInPaise, SplitEditor } from "@/components/forms/split-editor";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { paiseToInput } from "@/lib/money";
import { saveExpense } from "@/server/actions/money";
import type { ExpenseDTO } from "@/server/services/expenses";

type Props = {
  members: Member[];
  me: string;
  today: string;
  categories: { id: string; name: string }[];
  expense?: ExpenseDTO;
  trigger?: ReactNode;
  param?: string;
};

export function ExpenseDialog(props: Props) {
  const { expense, trigger, param } = props;
  return (
    <FormDialog title={expense ? "Edit expense" : "Add expense"} trigger={trigger} param={param}>
      {(close) => <ExpenseForm {...props} close={close} />}
    </FormDialog>
  );
}

function ExpenseForm({ members, me, today, categories, expense, close }: Props & { close: () => void }) {
  const [amount, setAmount] = useState(paiseToInput(expense?.amount));
  const linked = Boolean(expense && expense.source !== "MANUAL");
  return (
    <ActionForm
      action={saveExpense}
      submitLabel={expense ? "Save changes" : "Add expense"}
      successMessage={expense ? "Expense updated" : "Expense added"}
      onSuccess={close}
      onCancel={close}
      confirmable={{ POSSIBLE_DUPLICATE: { field: "allowDuplicate", title: "Is this a duplicate?", confirmLabel: "Add it anyway" } }}
    >
      {expense && <input type="hidden" name="id" value={expense.id} />}
      {linked && (
        <>
          <p className="rounded-lg bg-muted px-3 py-2 text-[0.82rem] text-muted-foreground">
            This expense was created from another record, so its amount, date and payer are changed there. You can still edit the title, category, notes and split.
          </p>
          <input type="hidden" name="amount" value={amount} />
          <input type="hidden" name="date" value={expense!.date} />
          <input type="hidden" name="paidById" value={expense!.paidBy.id} />
          <input type="hidden" name="paymentMethod" value={expense!.paymentMethod} />
        </>
      )}
      {!linked && (
        <Field name="amount" label="Amount">
          <MoneyInput name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={!expense} />
        </Field>
      )}
      <Field name="title" label="What was it for?">
        <Input name="title" defaultValue={expense?.title} placeholder="Auto to the market" maxLength={120} />
      </Field>
      <FieldRow>
        <Field name="categoryId" label="Category">
          <OptionSelect name="categoryId" defaultValue={expense?.category.id ?? ""} empty="Choose a category" options={namedOptions(categories)} />
        </Field>
        {!linked && (
          <Field name="date" label="Date">
            <Input name="date" type="date" defaultValue={expense?.date ?? today} />
          </Field>
        )}
      </FieldRow>
      {!linked && (
        <FieldRow>
          <Field name="paidById" label="Paid by">
            <MemberSelect name="paidById" members={members} defaultValue={expense?.paidBy.id ?? me} />
          </Field>
          <Field name="paymentMethod" label="Payment method">
            <PaymentSelect name="paymentMethod" defaultValue={expense?.paymentMethod ?? "UPI"} />
          </Field>
        </FieldRow>
      )}
      <SplitEditor members={members} me={me} total={amountInPaise(amount)} defaults={expense} />
      <Field name="description" label="Notes" optional>
        <Textarea name="description" defaultValue={expense?.description ?? ""} rows={2} />
      </Field>
      <Field name="file" label="Receipt" optional>
        <FileInput label="Attach a receipt" />
      </Field>
    </ActionForm>
  );
}
