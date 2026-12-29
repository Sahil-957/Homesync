"use client";

import type { ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { FileInput, MemberSelect, MoneyInput, OptionSelect, type Member } from "@/components/forms/inputs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { paiseToInput } from "@/lib/money";
import { addDeposit, endRent, saveRent } from "@/server/actions/money";
import type { RentDTO } from "@/server/services/rent";

export function RentDialog({ rent, today, trigger, param }: { rent?: RentDTO; today: string; trigger: ReactNode; param?: string }) {
  return (
    <FormDialog title={rent ? "Edit rent agreement" : "Set up rent"} description="A rent bill is added for every month from the first due date." trigger={trigger} param={param}>
      {(close) => (
        <ActionForm action={saveRent} submitLabel={rent ? "Save changes" : "Set up rent"} successMessage="Rent agreement saved" onSuccess={close} onCancel={close}>
          {rent && <input type="hidden" name="id" value={rent.id} />}
          <FieldRow>
            <Field name="propertyName" label="Property">
              <Input name="propertyName" defaultValue={rent?.propertyName} placeholder="Flat 4B, Green Heights" />
            </Field>
            <Field name="monthlyRent" label="Monthly rent">
              <MoneyInput name="monthlyRent" defaultValue={paiseToInput(rent?.monthlyRent)} />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="startDate" label="Agreement starts">
              <Input name="startDate" type="date" defaultValue={rent?.startDate ?? today} />
            </Field>
            <Field name="endDate" label="Agreement ends" optional>
              <Input name="endDate" type="date" defaultValue={rent?.endDate ?? ""} />
            </Field>
          </FieldRow>
          <Field name="firstDueDate" label="First due date to track" hint="Its day of the month becomes the monthly due date.">
            <Input name="firstDueDate" type="date" defaultValue={rent?.firstDueDate ?? today} />
          </Field>
          <FieldRow>
            <Field name="landlordName" label="Landlord" optional>
              <Input name="landlordName" defaultValue={rent?.landlordName ?? ""} />
            </Field>
            <Field name="landlordContact" label="Landlord’s contact" optional>
              <Input name="landlordContact" defaultValue={rent?.landlordContact ?? ""} />
            </Field>
          </FieldRow>
          <Field name="notes" label="Notes" optional>
            <Textarea name="notes" rows={2} defaultValue={rent?.notes ?? ""} />
          </Field>
          <Field name="file" label="Rent agreement" optional>
            <FileInput label="Attach the agreement" />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function DepositDialog({ rentRecordId, members, me, today, trigger }: { rentRecordId: string; members: Member[]; me: string; today: string; trigger: ReactNode }) {
  return (
    <FormDialog title="Record security deposit" description="Deposits are refundable, so they are tracked here and not counted as spending." trigger={trigger}>
      {(close) => (
        <ActionForm action={addDeposit} submitLabel="Record deposit" successMessage="Deposit recorded" onSuccess={close} onCancel={close}>
          <input type="hidden" name="rentRecordId" value={rentRecordId} />
          <FieldRow>
            <Field name="direction" label="What happened?">
              <OptionSelect name="direction" options={[{ value: "PAID", label: "Paid to landlord" }, { value: "REFUNDED", label: "Refunded by landlord" }]} />
            </Field>
            <Field name="amount" label="Amount">
              <MoneyInput name="amount" />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="memberId" label="Paid or received by">
              <MemberSelect name="memberId" members={members} defaultValue={me} />
            </Field>
            <Field name="date" label="Date">
              <Input name="date" type="date" defaultValue={today} />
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

export function EndRentDialog({ id, today, trigger }: { id: string; today: string; trigger: ReactNode }) {
  return (
    <FormDialog title="End this agreement" description="No more rent bills will be added. Unpaid bills due after the end date are skipped. History is kept." trigger={trigger}>
      {(close) => (
        <ActionForm action={endRent} submitLabel="End agreement" successMessage="Rent agreement ended" onSuccess={close} onCancel={close}>
          <input type="hidden" name="id" value={id} />
          <Field name="endDate" label="Last day">
            <Input name="endDate" type="date" defaultValue={today} />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}
