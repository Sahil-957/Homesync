"use client";

import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { MemberSelect, MoneyInput, OptionSelect, PaymentSelect, QtyInput, type Member } from "@/components/forms/inputs";
import { labelOptions } from "@/components/forms/options";
import { amountInPaise, SplitEditor } from "@/components/forms/split-editor";
import { WeekdayPicker } from "@/components/forms/weekday-picker";
import { Input } from "@/components/ui/input";
import { DELIVERY_KINDS } from "@/lib/constants";
import { formatDate, formatMonth, monthOf, monthStart, weekdayName } from "@/lib/dates";
import { formatPaise, paiseToInput } from "@/lib/money";
import { formatDelivered, milliToInput } from "@/lib/units";
import { payDelivery, saveDelivery, setDeliveryDays, stopDelivery } from "@/server/actions/house";
import type { DeliveryDTO } from "@/server/services/deliveries";

export type DeliveryKind = keyof typeof DELIVERY_KINDS;
/** What each kind is usually counted in, and how many come on an ordinary day. */
const USUAL: Record<DeliveryKind, { name: string; unit: string; quantity: string }> = {
  MILK: { name: "Milk", unit: "litre", quantity: "1" },
  WATER: { name: "Water cans", unit: "can", quantity: "0" },
  NEWSPAPER: { name: "Newspaper", unit: "paper", quantity: "1" },
  TIFFIN: { name: "Tiffin", unit: "meal", quantity: "1" },
  LAUNDRY: { name: "Ironing", unit: "piece", quantity: "0" },
  OTHER: { name: "", unit: "piece", quantity: "1" },
};
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

export function DeliveryDialog({ delivery, kind, today, trigger, param }: { delivery?: DeliveryDTO; kind?: DeliveryKind; today: string; trigger: ReactNode; param?: string }) {
  return (
    <FormDialog title={delivery ? `Edit ${delivery.name.toLowerCase()}` : "Add a delivery"} description={delivery ? undefined : "Set what usually comes. After that, only mark the days that were different."} trigger={trigger} param={param}>
      {(close) => <DeliveryForm delivery={delivery} kind={kind} today={today} close={close} />}
    </FormDialog>
  );
}

function DeliveryForm({ delivery, kind: initial = "MILK", today, close }: { delivery?: DeliveryDTO; kind?: DeliveryKind; today: string; close: () => void }) {
  const [kind, setKind] = useState<DeliveryKind>(delivery?.kind ?? initial);
  const [name, setName] = useState(delivery?.name ?? USUAL[initial].name);
  const [unit, setUnit] = useState(delivery?.unitName ?? USUAL[initial].unit);
  const [quantity, setQuantity] = useState(delivery ? milliToInput(delivery.terms.quantity) : USUAL[initial].quantity);
  const [price, setPrice] = useState(paiseToInput(delivery?.terms.unitPrice));
  const [weekdays, setWeekdays] = useState(delivery?.terms.weekdays.length ? delivery.terms.weekdays : EVERY_DAY);
  const terms = delivery?.terms;
  const changed = terms && (milliToInput(terms.quantity) !== quantity || paiseToInput(terms.unitPrice) !== price || [...weekdays].sort().join() !== (terms.weekdays.length ? terms.weekdays : EVERY_DAY).join());
  return (
    <ActionForm action={saveDelivery} submitLabel={delivery ? "Save changes" : "Add delivery"} successMessage={delivery ? "Delivery updated" : "Delivery added"} onSuccess={close} onCancel={close}>
      {delivery && <input type="hidden" name="id" value={delivery.id} />}
      <input type="hidden" name="weekdays" value={JSON.stringify(weekdays)} />
      <FieldRow>
        <Field name="kind" label="What comes?">
          <OptionSelect
            name="kind"
            value={kind}
            options={labelOptions(DELIVERY_KINDS)}
            onChange={(e) => {
              const next = e.target.value as DeliveryKind;
              setKind(next);
              if (delivery) return;
              setName(USUAL[next].name);
              setUnit(USUAL[next].unit);
              setQuantity(USUAL[next].quantity);
            }}
          />
        </Field>
        <Field name="name" label="Name">
          <Input name="name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="quantity" label="Usually comes" hint="Each delivery day. Enter 0 if it comes only when you ask.">
          <QtyInput name="quantity" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field name="unitName" label="Counted in">
          <Input name="unitName" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="litre" />
        </Field>
      </FieldRow>
      <Field name="unitPrice" label={`Price of one ${unit || "piece"}`}>
        <MoneyInput name="unitPrice" value={price} onChange={(e) => setPrice(e.target.value)} />
      </Field>
      {quantity !== "0" && <WeekdayPicker label="Comes on" value={weekdays} onChange={setWeekdays} />}
      {changed && (
        <Field name="from" label="New price or quantity starts" hint="Days before this keep the old one.">
          <Input name="from" type="date" defaultValue={today} />
        </Field>
      )}
      <Field name="startDate" label="Count from" hint={delivery ? undefined : "Leave out days you have already paid for."}>
        <Input name="startDate" type="date" defaultValue={delivery?.startDate ?? monthStart(monthOf(today))} />
      </Field>
      <FieldRow>
        <Field name="vendorName" label="Who brings it" optional>
          <Input name="vendorName" defaultValue={delivery?.vendorName ?? ""} />
        </Field>
        <Field name="vendorPhone" label="Phone" optional>
          <Input name="vendorPhone" type="tel" defaultValue={delivery?.vendorPhone ?? ""} />
        </Field>
      </FieldRow>
    </ActionForm>
  );
}

type Day = DeliveryDTO["days"][number];
type DayProps = { delivery: Pick<DeliveryDTO, "id" | "name" | "unitName">; day: Day };

export function DeliveryDayDialog({ trigger, ...props }: DayProps & { trigger: ReactNode }) {
  return (
    <FormDialog title={`${weekdayName(props.day.date)}, ${formatDate(props.day.date)}`} description={props.delivery.name} trigger={trigger}>
      {(close) => <DayForm {...props} close={close} />}
    </FormDialog>
  );
}

function DayForm({ delivery, day, close }: DayProps & { close: () => void }) {
  const [mode, setMode] = useState<"usual" | "none" | "other">(day.quantity === day.usual ? "usual" : day.quantity === 0 ? "none" : "other");
  const [other, setOther] = useState(milliToInput(day.quantity || 1000));
  const choices = [
    { value: "usual" as const, label: day.usual ? `As usual, ${formatDelivered(day.usual, delivery.unitName)}` : "Nothing came" },
    ...(day.usual ? [{ value: "none" as const, label: "Nothing came" }] : []),
    { value: "other" as const, label: day.usual ? "A different amount" : "Something came" },
  ];
  return (
    <ActionForm action={setDeliveryDays} submitLabel="Save" successMessage="Saved" onSuccess={close} onCancel={close}>
      <input type="hidden" name="deliveryId" value={delivery.id} />
      <input type="hidden" name="from" value={day.date} />
      {mode === "none" && <input type="hidden" name="quantity" value="0" />}
      <div className="grid gap-2" role="radiogroup" aria-label="What came">
        {choices.map((c) => (
          <button key={c.value} type="button" role="radio" aria-checked={mode === c.value} onClick={() => setMode(c.value)} className={cn("h-11 rounded-lg border px-3 text-left font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50", mode === c.value ? "border-primary bg-accent text-accent-foreground" : "text-muted-foreground")}>
            {c.label}
          </button>
        ))}
      </div>
      {mode === "other" && (
        <Field name="quantity" label={`How many ${delivery.unitName}s?`}>
          <QtyInput name="quantity" value={other} onChange={(e) => setOther(e.target.value)} autoFocus />
        </Field>
      )}
      <Field name="to" label="Same until" optional hint="For several days at once, such as when you are away.">
        <Input name="to" type="date" min={day.date} />
      </Field>
    </ActionForm>
  );
}

export function StopDeliveryDialog({ delivery, today, trigger }: { delivery: DeliveryDTO; today: string; trigger: ReactNode }) {
  return (
    <FormDialog title={`Stop ${delivery.name.toLowerCase()}`} description="Days after this are not counted. Everything before stays, and you can start it again." trigger={trigger}>
      {(close) => (
        <ActionForm action={stopDelivery} submitLabel="Stop delivery" successMessage="Delivery stopped" onSuccess={close} onCancel={close}>
          <input type="hidden" name="id" value={delivery.id} />
          <Field name="endDate" label="Last day it came">
            <Input name="endDate" type="date" defaultValue={today} min={delivery.startDate} />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}

type PayProps = { delivery: DeliveryDTO; month: string; members: Member[]; me: string; today: string };

export function PayDeliveryDialog({ trigger, ...props }: PayProps & { trigger: ReactNode }) {
  const { delivery, month } = props;
  return (
    <FormDialog title={`Pay for ${delivery.name.toLowerCase()}`} description={`${formatMonth(month)}: ${formatDelivered(delivery.soFar.quantity, delivery.unitName)}, ${formatPaise(delivery.left)} to pay. Paying it adds one shared expense.`} trigger={trigger}>
      {(close) => <PayForm {...props} close={close} />}
    </FormDialog>
  );
}

function PayForm({ delivery, month, members, me, today, close }: PayProps & { close: () => void }) {
  // Nobody hands over paise, and small differences count as settled.
  const [amount, setAmount] = useState(paiseToInput(Math.round(delivery.left / 100) * 100));
  return (
    <ActionForm action={payDelivery} submitLabel="Record payment" successMessage="Paid and expense added" onSuccess={close} onCancel={close}>
      <input type="hidden" name="deliveryId" value={delivery.id} />
      <input type="hidden" name="month" value={month} />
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
    </ActionForm>
  );
}
