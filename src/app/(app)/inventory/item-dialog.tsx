"use client";

import type { ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { MoneyInput, OptionSelect, QtyInput } from "@/components/forms/inputs";
import { namedOptions } from "@/components/forms/options";
import { Input } from "@/components/ui/input";
import { paiseToInput } from "@/lib/money";
import { milliToInput, UNIT_CODES, unitLabel } from "@/lib/units";
import { saveItem } from "@/server/actions/kitchen";
import type { ItemDTO } from "@/server/services/inventory";

type Option = { id: string; name: string };

export function ItemDialog({ item, categories, locations, trigger, param }: { item?: ItemDTO; categories: Option[]; locations: Option[]; trigger?: ReactNode; param?: string }) {
  return (
    <FormDialog title={item ? "Edit item" : "Add item"} trigger={trigger} param={param}>
      {(close) => (
        <ActionForm action={saveItem} submitLabel={item ? "Save changes" : "Add item"} successMessage={item ? "Item updated" : "Item added"} onSuccess={close} onCancel={close}>
          {item && <input type="hidden" name="id" value={item.id} />}
          <Field name="name" label="Name">
            <Input name="name" defaultValue={item?.name} placeholder="Basmati rice" autoFocus={!item} />
          </Field>
          <FieldRow>
            <Field name="categoryId" label="Category">
              <OptionSelect name="categoryId" defaultValue={item?.category.id ?? ""} empty="Choose a category" options={namedOptions(categories)} />
            </Field>
            <Field name="unit" label="Measured in" hint={item ? undefined : "This cannot change once the item has history."}>
              <OptionSelect name="unit" defaultValue={item?.unit ?? "KG"} options={UNIT_CODES.map((u) => ({ value: u, label: unitLabel(u) }))} />
            </Field>
          </FieldRow>
          <FieldRow>
            {!item && (
              <Field name="openingStock" label="In stock now" optional>
                <QtyInput name="openingStock" />
              </Field>
            )}
            <Field name="minStock" label="Alert when below" optional hint="Leave empty for no low-stock alert.">
              <QtyInput name="minStock" defaultValue={item?.min ? milliToInput(item.min) : ""} />
            </Field>
            <Field name="reorderQuantity" label="Usual amount to buy" optional>
              <QtyInput name="reorderQuantity" defaultValue={milliToInput(item?.reorder)} />
            </Field>
            {item && (
              <Field name="lastPrice" label="Price per unit" optional hint="Updated by each purchase.">
                <MoneyInput name="lastPrice" defaultValue={paiseToInput(item.lastPrice)} />
              </Field>
            )}
          </FieldRow>
          <FieldRow>
            <Field name="locationId" label="Kept in" optional>
              <OptionSelect name="locationId" defaultValue={item?.location?.id ?? ""} empty="Not set" options={namedOptions(locations)} />
            </Field>
            <Field name="expiryDate" label="Expiry date" optional>
              <Input name="expiryDate" type="date" defaultValue={item?.expiryDate ?? ""} />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="preferredBrand" label="Preferred brand" optional>
              <Input name="preferredBrand" defaultValue={item?.brand ?? ""} />
            </Field>
            <Field name="description" label="Notes" optional>
              <Input name="description" defaultValue={item?.description ?? ""} />
            </Field>
          </FieldRow>
        </ActionForm>
      )}
    </FormDialog>
  );
}
