"use client";

import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { ActionForm, Field } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { QtyInput } from "@/components/forms/inputs";
import { ItemPicker, type PickableItem } from "@/components/forms/item-picker";
import { Input } from "@/components/ui/input";
import { formatQty, toMilli, unitLabel } from "@/lib/units";
import { changeStock } from "@/server/actions/kitchen";

const KINDS = [
  { value: "CONSUMPTION", label: "Used", sign: -1 },
  { value: "ADDITION", label: "Added", sign: 1 },
  { value: "WASTAGE", label: "Spoiled", sign: -1 },
  { value: "RETURN", label: "Returned", sign: -1 },
  { value: "ADJUSTMENT", label: "Counted", sign: 0 },
] as const;

const HINTS = {
  CONSUMPTION: undefined,
  ADDITION: "For stock you did not buy. Record shopping as a purchase so the cost is counted.",
  WASTAGE: undefined,
  RETURN: "Takes it out of stock. If the store refunded you, edit the purchase as well.",
  ADJUSTMENT: "Enter how much is really there. The difference is recorded as a correction.",
} as const;

export function StockDialog({ items, item, trigger, param }: { items: PickableItem[]; item?: PickableItem; trigger?: ReactNode; param?: string }) {
  return (
    <FormDialog title={item ? `Update ${item.name}` : "Update inventory"} trigger={trigger} param={param}>
      {(close) => <StockForm items={items} initial={item} close={close} />}
    </FormDialog>
  );
}

function StockForm({ items, initial, close }: { items: PickableItem[]; initial?: PickableItem; close: () => void }) {
  const [item, setItem] = useState(initial);
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("CONSUMPTION");
  const [quantity, setQuantity] = useState("");
  const milli = /^\d+(\.\d{1,3})?$/.test(quantity) ? toMilli(quantity) : null;
  const sign = KINDS.find((k) => k.value === kind)!.sign;
  const after = item && milli !== null ? (sign === 0 ? milli : item.stock + sign * milli) : null;
  return (
    <ActionForm
      action={changeStock}
      submitLabel="Update stock"
      successMessage="Stock updated"
      onSuccess={close}
      onCancel={close}
      confirmable={{ NEGATIVE_STOCK: { field: "allowNegative", title: "This is more than you have recorded", confirmLabel: "Record it anyway" } }}
    >
      <input type="hidden" name="itemId" value={item?.id ?? ""} />
      <input type="hidden" name="kind" value={kind} />
      {!initial && (
        <Field name="itemId" label="Item">
          <ItemPicker items={items} value={item?.id} onSelect={setItem} />
        </Field>
      )}
      <fieldset>
        <legend className="mb-1.5 text-[0.82rem] font-medium">What happened?</legend>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1 sm:grid-cols-5" role="radiogroup">
          {KINDS.map((k) => (
            <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} onClick={() => setKind(k.value)} className={cn("h-9 rounded-md text-[0.82rem] font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-7", kind === k.value && "bg-card text-foreground shadow-sm")}>
              {k.label}
            </button>
          ))}
        </div>
        {HINTS[kind] && <p className="mt-1.5 text-[0.78rem] text-muted-foreground">{HINTS[kind]}</p>}
      </fieldset>
      <Field name="quantity" label={`${sign === 0 ? "Actual stock" : "Quantity"}${item ? ` (${unitLabel(item.unit)})` : ""}`}>
        <QtyInput name="quantity" value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus={Boolean(initial)} />
      </Field>
      {item && (
        <p className="text-sm text-muted-foreground tabular-nums">
          {formatQty(item.stock, item.unit)} now{after !== null && <>, <span className={cn("font-medium text-foreground", after < 0 && "text-destructive")}>{formatQty(after, item.unit)}</span> after this</>}
        </p>
      )}
      <Field name="reason" label="Note" optional>
        <Input name="reason" />
      </Field>
    </ActionForm>
  );
}
