"use client";

import { useState, type ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { FileInput, MemberSelect, MoneyInput, OptionSelect, PaymentSelect, QtyInput, type Member } from "@/components/forms/inputs";
import { labelOptions, namedOptions } from "@/components/forms/options";
import { amountInPaise, SplitEditor } from "@/components/forms/split-editor";
import { Input } from "@/components/ui/input";
import { BILL_TYPES, FREQUENCIES } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { paiseToInput } from "@/lib/money";
import { formatUnits } from "@/lib/units";
import { payBill, saveBill, saveSchedule } from "@/server/actions/money";
import type { BillDTO, ScheduleDTO } from "@/server/services/bills";

export type NotedMeter = { reading: number; date: string } | null;
type BillProps = { bill?: BillDTO; today: string; lastReading: number | null; noted: NotedMeter };

export function BillDialog({ trigger, param, ...props }: BillProps & { trigger?: ReactNode; param?: string }) {
  return (
    <FormDialog title={props.bill ? "Edit bill" : "Add bill"} description={props.bill ? undefined : "For a one-off bill. If it repeats, set up a recurring bill."} trigger={trigger} param={param}>
      {(close) => <BillForm {...props} close={close} />}
    </FormDialog>
  );
}

function BillForm({ bill, today, lastReading, noted, close }: BillProps & { close: () => void }) {
  const [type, setType] = useState<string>(bill?.type ?? "ELECTRICITY");
  // The name follows the type until someone writes their own.
  const [title, setTitle] = useState(bill?.title);
  const [previous, setPrevious] = useState(paiseToInput(bill?.reading?.previous ?? (type === "ELECTRICITY" ? lastReading : null)));
  const [current, setCurrent] = useState(paiseToInput(bill?.reading?.current));
  const units = current ? amountInPaise(current) - amountInPaise(previous) : null;
  // A prefilled previous reading alone should not count as an incomplete entry.
  const sendReadings = type === "ELECTRICITY" && (current !== "" || Boolean(bill?.reading));
  return (
    <ActionForm action={saveBill} submitLabel={bill ? "Save changes" : "Add bill"} successMessage={bill ? "Bill updated" : "Bill added"} onSuccess={close} onCancel={close}>
      {bill && <input type="hidden" name="id" value={bill.id} />}
      <FieldRow>
        <Field name="type" label="Type">
          <OptionSelect name="type" value={type} onChange={(e) => setType(e.target.value)} options={labelOptions(BILL_TYPES)} />
        </Field>
        <Field name="title" label="Name">
          <Input name="title" value={title ?? BILL_TYPES[type as keyof typeof BILL_TYPES]} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </FieldRow>
      {type === "ELECTRICITY" && (
        <div className="space-y-2">
          <FieldRow>
            <Field name="previousReading" label="Previous reading" optional>
              <QtyInput name={sendReadings ? "previousReading" : undefined} value={previous} onChange={(e) => setPrevious(e.target.value)} />
            </Field>
            <Field name="currentReading" label="Current reading" optional>
              <QtyInput name={sendReadings ? "currentReading" : undefined} value={current} onChange={(e) => setCurrent(e.target.value)} />
            </Field>
          </FieldRow>
          {units !== null && units >= 0 ? (
            <p className="text-[0.8rem] text-muted-foreground">{formatUnits(units)} units used</p>
          ) : (
            noted && <p className="text-[0.8rem] text-muted-foreground">You noted {formatUnits(noted.reading)} on {formatDate(noted.date)}. Copy the readings printed on the bill.</p>
          )}
        </div>
      )}
      <Field name="amount" label="Amount" hint={bill?.estimated ? "This is an estimate. Enter the amount on the actual bill." : undefined}>
        <MoneyInput name="amount" defaultValue={paiseToInput(bill?.amount)} />
      </Field>
      <FieldRow>
        <Field name="billDate" label="Bill date" optional>
          <Input name="billDate" type="date" defaultValue={bill?.billDate ?? ""} />
        </Field>
        <Field name="dueDate" label="Due date">
          <Input name="dueDate" type="date" defaultValue={bill?.dueDate ?? today} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="reference" label="Bill number" optional>
          <Input name="reference" defaultValue={bill?.reference ?? ""} />
        </Field>
        <Field name="notes" label="Notes" optional>
          <Input name="notes" defaultValue={bill?.notes ?? ""} />
        </Field>
      </FieldRow>
      <Field name="file" label="Bill copy" optional>
        <FileInput label="Attach the bill" />
      </Field>
    </ActionForm>
  );
}

export function PayBillDialog({ bill, members, me, today, trigger }: { bill: BillDTO; members: Member[]; me: string; today: string; trigger: ReactNode }) {
  return (
    <FormDialog title={`Pay ${bill.title}`} description={`Due ${formatDate(bill.dueDate)}. Paying it adds one shared expense.`} trigger={trigger}>
      {(close) => <PayBillForm bill={bill} members={members} me={me} today={today} close={close} />}
    </FormDialog>
  );
}

function PayBillForm({ bill, members, me, today, close }: { bill: BillDTO; members: Member[]; me: string; today: string; close: () => void }) {
  const [amount, setAmount] = useState(paiseToInput(bill.amount));
  return (
    <ActionForm action={payBill} submitLabel="Mark as paid" successMessage="Bill paid and expense added" onSuccess={close} onCancel={close}>
      <input type="hidden" name="id" value={bill.id} />
      <FieldRow>
        <Field name="amount" label="Amount paid" hint={bill.estimated ? "Estimated. Change it to what you actually paid." : undefined}>
          <MoneyInput name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field name="paidDate" label="Paid on">
          <Input name="paidDate" type="date" defaultValue={today} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="paidById" label="Paid by">
          <MemberSelect name="paidById" members={members} defaultValue={me} />
        </Field>
        <Field name="paymentMethod" label="Payment method">
          <PaymentSelect name="paymentMethod" />
        </Field>
      </FieldRow>
      <SplitEditor members={members} me={me} total={amountInPaise(amount)} />
      <Field name="reference" label="Reference" optional>
        <Input name="reference" defaultValue={bill.reference ?? ""} placeholder="UPI reference number" />
      </Field>
      <Field name="file" label="Payment receipt" optional>
        <FileInput label="Attach the receipt" />
      </Field>
    </ActionForm>
  );
}

type ScheduleProps = { schedule?: ScheduleDTO; type?: keyof typeof BILL_TYPES; categories: { id: string; name: string; systemKey: string | null }[]; today: string };

export function ScheduleDialog({ trigger, param, ...props }: ScheduleProps & { trigger?: ReactNode; param?: string }) {
  return (
    <FormDialog title={props.schedule ? "Edit recurring bill" : "Set up a recurring bill"} description="HomeSync adds each bill about six weeks before it is due." trigger={trigger} param={param}>
      {(close) => <ScheduleForm {...props} close={close} />}
    </FormDialog>
  );
}

function ScheduleForm({ schedule, type: initial = "INTERNET", categories, today, close }: ScheduleProps & { close: () => void }) {
  const byKey = (key: string) => categories.find((c) => c.systemKey === key)?.id ?? "";
  const [type, setType] = useState<string>(schedule?.type ?? initial);
  const [name, setName] = useState(schedule?.name);
  const [categoryId, setCategoryId] = useState(schedule?.category.id ?? byKey(initial));
  const types = Object.fromEntries(Object.entries(BILL_TYPES).filter(([key]) => key !== "RENT"));
  return (
    <ActionForm action={saveSchedule} submitLabel={schedule ? "Save changes" : "Set up bill"} successMessage="Recurring bill saved" onSuccess={close} onCancel={close}>
      {schedule && <input type="hidden" name="id" value={schedule.id} />}
      <FieldRow>
        <Field name="type" label="Type" hint="Rent is set up on the Rent page.">
          <OptionSelect
            name="type"
            value={type}
            options={labelOptions(types)}
            onChange={(e) => {
              setType(e.target.value);
              setCategoryId(byKey(e.target.value) || categoryId);
            }}
          />
        </Field>
        <Field name="name" label="Name">
          <Input name="name" value={name ?? BILL_TYPES[type as keyof typeof BILL_TYPES]} onChange={(e) => setName(e.target.value)} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="estimatedAmount" label="Usual amount" hint="You can enter the exact amount when you pay.">
          <MoneyInput name="estimatedAmount" defaultValue={paiseToInput(schedule?.estimatedAmount)} />
        </Field>
        <Field name="frequency" label="Repeats">
          <OptionSelect name="frequency" defaultValue={schedule?.frequency ?? "MONTHLY"} options={labelOptions(FREQUENCIES)} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="firstDueDate" label="First due date" hint="Bills are created from this date.">
          <Input name="firstDueDate" type="date" defaultValue={schedule?.firstDueDate ?? today} />
        </Field>
        <Field name="endDate" label="Ends on" optional>
          <Input name="endDate" type="date" defaultValue={schedule?.endDate ?? ""} />
        </Field>
      </FieldRow>
      <Field name="categoryId" label="Expense category">
        <OptionSelect name="categoryId" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} options={namedOptions(categories)} />
      </Field>
      <FieldRow>
        <Field name="provider" label="Provider" optional>
          <Input name="provider" defaultValue={schedule?.provider ?? ""} placeholder="Airtel" />
        </Field>
        <Field name="accountNumber" label="Account number" optional>
          <Input name="accountNumber" defaultValue={schedule?.accountNumber ?? ""} />
        </Field>
      </FieldRow>
    </ActionForm>
  );
}
