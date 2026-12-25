"use client";

import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { MemberSelect, MoneyInput, OptionSelect, PaymentSelect, type Member } from "@/components/forms/inputs";
import { labelOptions } from "@/components/forms/options";
import { amountInPaise, SplitEditor } from "@/components/forms/split-editor";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ATTENDANCE, PER_DAY_BASIS, WEEKDAY_NAMES } from "@/lib/constants";
import { formatDate, formatMonth, weekdayName } from "@/lib/dates";
import { formatPaise, paiseToInput } from "@/lib/money";
import { markAttendance, paySalary, saveStaff, setSalaryAdjustment } from "@/server/actions/home";
import type { SalaryMonth, StaffDTO } from "@/server/services/staff";

export function StaffDialog({ staff, today, trigger }: { staff?: StaffDTO; today: string; trigger: ReactNode }) {
  return (
    <FormDialog title={staff ? `Edit ${staff.name}` : "Add your maid"} trigger={trigger}>
      {(close) => <StaffForm staff={staff} today={today} close={close} />}
    </FormDialog>
  );
}

function StaffForm({ staff, today, close }: { staff?: StaffDTO; today: string; close: () => void }) {
  const [mode, setMode] = useState<string>(staff?.deductionMode ?? "NONE");
  const [off, setOff] = useState(staff?.weeklyOffDays ?? []);
  return (
    <ActionForm action={saveStaff} submitLabel={staff ? "Save changes" : "Add"} successMessage={staff ? "Details updated" : "Added. You can mark attendance now."} onSuccess={close} onCancel={close}>
      {staff && <input type="hidden" name="id" value={staff.id} />}
      <input type="hidden" name="weeklyOffDays" value={JSON.stringify(off)} />
      <FieldRow>
        <Field name="name" label="Name">
          <Input name="name" defaultValue={staff?.name} autoFocus={!staff} />
        </Field>
        <Field name="phone" label="Phone" optional>
          <Input name="phone" type="tel" defaultValue={staff?.phone ?? ""} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="monthlySalary" label="Monthly salary">
          <MoneyInput name="monthlySalary" defaultValue={paiseToInput(staff?.monthlySalary)} />
        </Field>
        <Field name="salaryDueDay" label="Salary due on" hint="Day of the following month, 1 to 28.">
          <Input name="salaryDueDay" type="number" inputMode="numeric" min={1} max={28} defaultValue={staff?.salaryDueDay ?? 5} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="joiningDate" label="Started on">
          <Input name="joiningDate" type="date" defaultValue={staff?.joiningDate ?? today} />
        </Field>
        <Field name="leavingDate" label="Last working day" optional>
          <Input name="leavingDate" type="date" defaultValue={staff?.leavingDate ?? ""} />
        </Field>
      </FieldRow>
      <fieldset>
        <legend className="mb-1.5 text-[0.82rem] font-medium">Weekly days off</legend>
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAY_NAMES.map((name, i) => {
            const on = off.includes(i + 1);
            return (
              <button key={name} type="button" aria-pressed={on} aria-label={name} onClick={() => setOff(on ? off.filter((d) => d !== i + 1) : [...off, i + 1])} className={cn("h-10 rounded-lg border text-[0.8rem] text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-8", on && "border-primary/40 bg-accent font-medium text-accent-foreground")}>
                {name.slice(0, 3)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <Field name="deductionMode" label="When days are missed">
        <OptionSelect name="deductionMode" value={mode} onChange={(e) => setMode(e.target.value)} options={[{ value: "NONE", label: "Pay the full salary" }, { value: "PER_DAY", label: "Deduct for each day missed" }]} />
      </Field>
      {mode === "PER_DAY" && (
        <div className="space-y-4 rounded-xl bg-muted p-3.5">
          <FieldRow>
            <Field name="perDayBasis" label="One day’s pay is salary divided by">
              <OptionSelect name="perDayBasis" defaultValue={staff?.perDayBasis ?? "CALENDAR_DAYS"} options={labelOptions(PER_DAY_BASIS)} />
            </Field>
            <Field name="paidLeavesAllowed" label="Paid days off each month" hint="Missed days up to this number are not deducted.">
              <Input name="paidLeavesAllowed" type="number" inputMode="numeric" min={0} max={31} defaultValue={staff?.paidLeavesAllowed ?? 2} />
            </Field>
          </FieldRow>
          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox name="deductLeaves" defaultChecked={staff?.deductLeaves ?? false} className="mt-0.5" />
            <span>Count days marked Leave as missed days too. Otherwise only Absent counts.</span>
          </label>
        </div>
      )}
      <Field name="notes" label="Notes" optional>
        <Input name="notes" defaultValue={staff?.notes ?? ""} />
      </Field>
    </ActionForm>
  );
}

type Status = keyof typeof ATTENDANCE;

export function DayDialog({ staffId, day, status, notes, today, trigger }: { staffId: string; day: string; status: Status | null; notes: string | null; today: string; trigger: ReactNode }) {
  return (
    <FormDialog title={`${weekdayName(day)}, ${formatDate(day)}`} trigger={trigger}>
      {(close) => <DayForm staffId={staffId} day={day} status={status} notes={notes} today={today} close={close} />}
    </FormDialog>
  );
}

function DayForm({ staffId, day, status, notes, today, close }: { staffId: string; day: string; status: Status | null; notes: string | null; today: string; close: () => void }) {
  const [value, setValue] = useState<Status | "">(status ?? "");
  const choices = (Object.keys(ATTENDANCE) as Status[]).filter((s) => day <= today || s === "LEAVE" || s === "HOLIDAY");
  return (
    <ActionForm action={markAttendance} submitLabel="Save" successMessage="Attendance saved" onSuccess={close} onCancel={close}>
      <input type="hidden" name="staffId" value={staffId} />
      <input type="hidden" name="date" value={day} />
      <input type="hidden" name="status" value={value} />
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Attendance">
        {choices.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={value === s} onClick={() => setValue(value === s ? "" : s)} className={cn("h-12 rounded-lg border font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50", value === s ? "border-primary bg-accent text-accent-foreground" : "text-muted-foreground")}>
            {ATTENDANCE[s]}
          </button>
        ))}
      </div>
      {status && value === "" && <p className="text-[0.82rem] text-muted-foreground">Saving will clear this day.</p>}
      <Field name="notes" label="Note" optional>
        <Input name="notes" defaultValue={notes ?? ""} />
      </Field>
    </ActionForm>
  );
}

export function AdjustDialog({ staff, salary, trigger }: { staff: StaffDTO; salary: SalaryMonth; trigger: ReactNode }) {
  const current = salary.breakdown.adjustmentPaise;
  return (
    <FormDialog title="Bonus or extra deduction" description={`${staff.name}, ${formatMonth(salary.month)}`} trigger={trigger}>
      {(close) => (
        <ActionForm action={setSalaryAdjustment} submitLabel="Save" successMessage="Salary updated" onSuccess={close} onCancel={close}>
          <input type="hidden" name="staffId" value={staff.id} />
          <input type="hidden" name="month" value={salary.month} />
          <Field name="adjustment" label="Amount" hint="Use a minus sign to deduct, such as -300. Enter 0 to remove it.">
            <MoneyInput name="adjustment" inputMode="text" defaultValue={current ? paiseToInput(current) : ""} autoFocus />
          </Field>
          <Field name="adjustmentReason" label="Reason" optional>
            <Input name="adjustmentReason" defaultValue={salary.adjustmentReason ?? ""} placeholder="Diwali bonus" />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}

type PayProps = { staff: StaffDTO; salary: SalaryMonth; members: Member[]; me: string; today: string };

export function PaySalaryDialog({ trigger, ...props }: PayProps & { trigger: ReactNode }) {
  return (
    <FormDialog title={`Pay ${props.staff.name}`} description={`${formatMonth(props.salary.month)} salary. ${formatPaise(props.salary.outstanding)} left to pay.`} trigger={trigger}>
      {(close) => <PayForm {...props} close={close} />}
    </FormDialog>
  );
}

function PayForm({ staff, salary, members, me, today, close }: PayProps & { close: () => void }) {
  const [amount, setAmount] = useState(paiseToInput(salary.outstanding));
  return (
    <ActionForm action={paySalary} submitLabel="Record payment" successMessage="Salary paid and expense added" onSuccess={close} onCancel={close}>
      <input type="hidden" name="staffId" value={staff.id} />
      <input type="hidden" name="month" value={salary.month} />
      <FieldRow>
        <Field name="amount" label="Amount paid">
          <MoneyInput name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field name="date" label="Paid on">
          <Input name="date" type="date" defaultValue={today} max={today} />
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
      <Field name="notes" label="Notes" optional>
        <Input name="notes" />
      </Field>
    </ActionForm>
  );
}
