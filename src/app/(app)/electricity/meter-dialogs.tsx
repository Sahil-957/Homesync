"use client";

import type { ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { MoneyInput, QtyInput } from "@/components/forms/inputs";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/dates";
import { paiseToInput } from "@/lib/money";
import { formatUnits } from "@/lib/units";
import { saveElectricityRate, saveMeterReading } from "@/server/actions/house";

export function MeterDialog({ last, today, trigger, param }: { last: { reading: number; date: string } | null; today: string; trigger: ReactNode; param?: string }) {
  return (
    <FormDialog title="Note the meter" description="Copy the number on your electricity meter. Any day will do." trigger={trigger} param={param}>
      {(close) => (
        <ActionForm
          action={saveMeterReading}
          submitLabel="Save reading"
          successMessage="Reading saved"
          onSuccess={close}
          onCancel={close}
          confirmable={{ BIG_JUMP: { field: "allowJump", title: "That looks like a lot", confirmLabel: "The number is right" } }}
        >
          <Field name="reading" label="Number on the meter (kWh)" hint={last ? `It showed ${formatUnits(last.reading)} on ${formatDate(last.date)}.` : "Leave out the red digit after the decimal point if there is one."}>
            <QtyInput name="reading" autoFocus />
          </Field>
          <Field name="date" label="Read on">
            <Input name="date" type="date" defaultValue={today} max={today} />
          </Field>
          {last && (
            <label className="flex items-start gap-2.5 text-sm">
              <Checkbox name="newMeter" className="mt-0.5" />
              <span>This is a new meter. Start counting again from this number.</span>
            </label>
          )}
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function RateDialog({ rate, fixed, trigger }: { rate: number | null; fixed: number; trigger: ReactNode }) {
  return (
    <FormDialog title="Cost of electricity" description="Only used for estimates. Leave it empty to work it out from your last bill." trigger={trigger}>
      {(close) => (
        <ActionForm action={saveElectricityRate} submitLabel="Save" successMessage="Estimates updated" onSuccess={close} onCancel={close}>
          <FieldRow>
            <Field name="rate" label="Price of one unit" optional>
              <MoneyInput name="rate" defaultValue={paiseToInput(rate)} placeholder="8.50" autoFocus />
            </Field>
            <Field name="fixed" label="Fixed charges on each bill" optional>
              <MoneyInput name="fixed" defaultValue={fixed ? paiseToInput(fixed) : ""} />
            </Field>
          </FieldRow>
        </ActionForm>
      )}
    </FormDialog>
  );
}
