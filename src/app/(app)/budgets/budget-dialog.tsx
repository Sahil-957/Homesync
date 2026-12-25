"use client";

import type { ReactNode } from "react";
import { ActionForm, Field } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { MoneyInput } from "@/components/forms/inputs";
import { formatMonth } from "@/lib/dates";
import { paiseToInput } from "@/lib/money";
import { setBudget } from "@/server/actions/money";

export function BudgetDialog({ month, categoryId, name, amount, trigger }: { month: string; categoryId: string | null; name: string; amount: number; trigger: ReactNode }) {
  return (
    <FormDialog title={`${name} budget`} trigger={trigger}>
      {(close) => (
        <ActionForm action={setBudget} submitLabel="Save budget" successMessage="Budget saved" onSuccess={close} onCancel={close}>
          <input type="hidden" name="month" value={month} />
          {categoryId && <input type="hidden" name="categoryId" value={categoryId} />}
          <Field name="amount" label="Monthly budget" hint={`Applies from ${formatMonth(month)} until you change it. Enter 0 to remove it.`}>
            <MoneyInput name="amount" defaultValue={paiseToInput(amount || null)} autoFocus />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}
