"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Panel } from "@/components/app/primitives";
import { ActionForm, Field, FieldRow, useFieldError } from "@/components/forms/action-form";
import { FileInput, MemberSelect, MoneyInput, OptionSelect, PaymentSelect, QtyInput, type Member } from "@/components/forms/inputs";
import { ItemPicker, type PickableItem } from "@/components/forms/item-picker";
import { namedOptions } from "@/components/forms/options";
import { amountInPaise, SplitEditor } from "@/components/forms/split-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatPaise, paiseToInput } from "@/lib/money";
import { compatibleUnits, convertMilli, formatQty, milliToInput, toMilli, UNIT_CODES, unitLabel, type UnitCode } from "@/lib/units";
import { uuid } from "@/lib/uuid";
import { savePurchase } from "@/server/actions/kitchen";
import type { PurchaseDTO } from "@/server/services/purchases";

export type StartingLine = { itemId?: string; name: string; quantity: number; unit: UnitCode };

type Line = {
  key: string;
  itemId?: string;
  /** Set when this product will be added to the inventory. */
  newName?: string;
  newCategoryId: string;
  brand: string;
  quantity: string;
  unit: UnitCode;
  unitPrice: string;
  total: string;
  expiryDate: string;
};

type Props = {
  members: Member[];
  me: string;
  today: string;
  items: PickableItem[];
  categories: { id: string; name: string }[];
  stores: string[];
  purchase?: PurchaseDTO;
  startWith?: StartingLine[];
  shoppingItemIds?: string[];
};

const quantityOf = (text: string) => (/^\d{1,8}(\.\d{1,3})?$/.test(text) ? toMilli(text) : 0);

export function PurchaseForm({ members, me, today, items, categories, stores, purchase, startWith, shoppingItemIds }: Props) {
  const router = useRouter();
  const blank = (): Line => ({ key: uuid(), newCategoryId: categories[0]?.id ?? "", brand: "", quantity: "", unit: "KG", unitPrice: "", total: "", expiryDate: "" });
  const [lines, setLines] = useState<Line[]>(() => {
    if (purchase) {
      return purchase.items.map((i) => ({ ...blank(), itemId: i.itemId, brand: i.brand ?? "", quantity: milliToInput(i.quantity), unit: i.unit, unitPrice: paiseToInput(i.unitPrice), total: paiseToInput(i.total) }));
    }
    if (startWith?.length) {
      return startWith.map((s) => ({ ...blank(), itemId: s.itemId, newName: s.itemId ? undefined : s.name, quantity: milliToInput(s.quantity), unit: s.unit }));
    }
    return [blank()];
  });
  const [discount, setDiscount] = useState(purchase?.discount ? paiseToInput(purchase.discount) : "");
  const [extra, setExtra] = useState(purchase?.extraCharges ? paiseToInput(purchase.extraCharges) : "");

  const itemsTotal = lines.reduce((sum, l) => sum + amountInPaise(l.total), 0);
  const total = itemsTotal - amountInPaise(discount) + amountInPaise(extra);

  const update = (key: string, change: Partial<Line>) =>
    setLines((all) =>
      all.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...change };
        const quantity = quantityOf(next.quantity);
        // Quantity and unit price give the total. Typing the total works out the unit price instead.
        if ("total" in change) next.unitPrice = quantity && next.total ? paiseToInput(Math.round((amountInPaise(next.total) * 1000) / quantity)) : next.unitPrice;
        else if (quantity && next.unitPrice) next.total = paiseToInput(Math.round((amountInPaise(next.unitPrice) * quantity) / 1000));
        return next;
      }),
    );

  const payload = lines
    .filter((l) => l.itemId || l.newName || l.quantity || l.total)
    .map((l) => ({
      itemId: l.itemId,
      newItem: !l.itemId && l.newName ? { name: l.newName, categoryId: l.newCategoryId } : undefined,
      brand: l.brand || undefined,
      quantity: l.quantity,
      unit: l.unit,
      totalPrice: l.total,
      expiryDate: l.expiryDate || undefined,
    }));

  return (
    <ActionForm
      action={savePurchase}
      inDialog={false}
      submitLabel={purchase ? "Save changes" : "Save purchase"}
      successMessage={purchase ? "Purchase updated" : "Purchase saved. Stock and expenses are up to date."}
      onSuccess={({ id }) => router.push(`/purchases/${id}`)}
      onCancel={() => router.back()}
      confirmable={{ NEGATIVE_STOCK: { field: "allowNegative", title: "Some of this has already been used", confirmLabel: "Save anyway" } }}
    >
      {purchase && <input type="hidden" name="id" value={purchase.id} />}
      {shoppingItemIds && <input type="hidden" name="shoppingItemIds" value={JSON.stringify(shoppingItemIds)} />}
      <input type="hidden" name="lines" value={JSON.stringify(payload)} />

      <Panel>
        <div className="space-y-4">
          <FieldRow>
            <Field name="storeName" label="Store">
              <Input name="storeName" list="stores" defaultValue={purchase?.storeName} placeholder="Where did you shop?" autoComplete="off" />
            </Field>
            <Field name="date" label="Date">
              <Input name="date" type="date" defaultValue={purchase?.date ?? today} max={today} />
            </Field>
          </FieldRow>
          <datalist id="stores">{stores.map((s) => <option key={s} value={s} />)}</datalist>
          <FieldRow>
            <Field name="purchasedById" label="Paid by">
              <MemberSelect name="purchasedById" members={members} defaultValue={purchase?.purchasedById ?? me} />
            </Field>
            <Field name="paymentMethod" label="Payment method">
              <PaymentSelect name="paymentMethod" defaultValue={purchase?.paymentMethod ?? "UPI"} />
            </Field>
          </FieldRow>
        </div>
      </Panel>

      <Panel title="Items" flush>
        <ul className="divide-y">
          {lines.map((line, index) => (
            <LineEditor
              key={line.key}
              line={line}
              number={index + 1}
              items={items}
              categories={categories}
              onChange={(change) => update(line.key, change)}
              onRemove={lines.length > 1 ? () => setLines((all) => all.filter((l) => l.key !== line.key)) : undefined}
            />
          ))}
        </ul>
        <div className="border-t px-4 py-3 sm:px-5">
          <LinesError />
          <Button type="button" variant="outline" onClick={() => setLines((all) => [...all, blank()])}>
            <Plus /> Add another item
          </Button>
        </div>
      </Panel>

      <Panel title="Total">
        <div className="space-y-4">
          <FieldRow>
            <Field name="discount" label="Discount" optional>
              <MoneyInput name="discount" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </Field>
            <Field name="extraCharges" label="Delivery, tax or tip" optional>
              <MoneyInput name="extraCharges" value={extra} onChange={(e) => setExtra(e.target.value)} />
            </Field>
          </FieldRow>
          <div className="flex items-baseline justify-between border-t pt-3">
            <span className="text-sm text-muted-foreground">Bill total</span>
            <span className="text-2xl font-semibold tracking-tight tabular-nums">{formatPaise(Math.max(0, total))}</span>
          </div>
          <SplitEditor members={members} me={me} total={Math.max(0, total)} defaults={purchase?.expense} />
          <Field name="notes" label="Notes" optional>
            <Input name="notes" defaultValue={purchase?.notes ?? ""} />
          </Field>
          <Field name="file" label="Receipt" optional>
            <FileInput label="Attach the receipt" />
          </Field>
        </div>
      </Panel>
    </ActionForm>
  );
}

function LinesError() {
  const error = useFieldError("lines");
  return error ? <p className="mb-2 text-[0.82rem] text-destructive">{error}</p> : null;
}

function LineEditor({ line, number, items, categories, onChange, onRemove }: { line: Line; number: number; items: PickableItem[]; categories: { id: string; name: string }[]; onChange: (change: Partial<Line>) => void; onRemove?: () => void }) {
  const item = items.find((i) => i.id === line.itemId);
  const units = item ? compatibleUnits(item.unit) : UNIT_CODES;
  const [details, setDetails] = useState(Boolean(line.brand || line.expiryDate));
  const quantity = quantityOf(line.quantity);
  const stocked = item && quantity ? convertMilli(quantity, line.unit, item.unit) : 0;
  const perUnit = stocked && line.total ? Math.round((amountInPaise(line.total) * 1000) / stocked) : null;
  const change = perUnit && item?.lastPrice ? Math.round(((perUnit - item.lastPrice) / item.lastPrice) * 100) : 0;
  const label = (text: string) => `${text} for item ${number}`;

  return (
    <li className="space-y-2.5 px-4 py-4 sm:px-5">
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <ItemPicker
            aria-label={label("Product")}
            items={items}
            value={line.itemId}
            text={line.newName}
            placeholder="Search or add a product"
            onSelect={(i) => onChange({ itemId: i.id, newName: undefined, unit: compatibleUnits(i.unit).includes(line.unit) ? line.unit : i.unit })}
            onCreate={(newName) => onChange({ itemId: undefined, newName })}
          />
        </div>
        {onRemove && (
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${number}`} onClick={onRemove}>
            <Trash2 />
          </Button>
        )}
      </div>
      {line.newName && !line.itemId && (
        <div className="flex items-center gap-2 text-[0.82rem] text-muted-foreground">
          <span className="shrink-0">New item in</span>
          <OptionSelect aria-label={label("Category")} value={line.newCategoryId} onChange={(e) => onChange({ newCategoryId: e.target.value })} options={namedOptions(categories)} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="space-y-1 text-[0.78rem] text-muted-foreground">
          Quantity
          <QtyInput value={line.quantity} onChange={(e) => onChange({ quantity: e.target.value })} />
        </label>
        <label className="space-y-1 text-[0.78rem] text-muted-foreground">
          Unit
          <OptionSelect value={line.unit} onChange={(e) => onChange({ unit: e.target.value as UnitCode })} options={units.map((u) => ({ value: u, label: unitLabel(u) }))} />
        </label>
        <label className="space-y-1 text-[0.78rem] text-muted-foreground">
          Price per {unitLabel(line.unit)}
          <MoneyInput value={line.unitPrice} onChange={(e) => onChange({ unitPrice: e.target.value })} />
        </label>
        <label className="space-y-1 text-[0.78rem] text-muted-foreground">
          Total
          <MoneyInput value={line.total} onChange={(e) => onChange({ total: e.target.value })} />
        </label>
      </div>
      {details && (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[0.78rem] text-muted-foreground">
            Brand
            <Input value={line.brand} onChange={(e) => onChange({ brand: e.target.value })} />
          </label>
          <label className="space-y-1 text-[0.78rem] text-muted-foreground">
            Expiry date
            <Input type="date" value={line.expiryDate} onChange={(e) => onChange({ expiryDate: e.target.value })} />
          </label>
        </div>
      )}
      <p className="flex flex-wrap gap-x-3 text-[0.8rem] text-muted-foreground">
        {item?.lastPrice && (
          <span className="tabular-nums">
            Last paid {formatPaise(item.lastPrice)}/{unitLabel(item.unit)}
            {change !== 0 && <span className={change > 0 ? "text-warning" : "text-ink-green"}>, now {Math.abs(change)}% {change > 0 ? "higher" : "lower"}</span>}
          </span>
        )}
        {item && <span className="tabular-nums">{formatQty(item.stock, item.unit)} in stock</span>}
        {!details && (
          <button type="button" className="text-primary hover:underline" onClick={() => setDetails(true)}>
            Add brand or expiry
          </button>
        )}
      </p>
    </li>
  );
}
