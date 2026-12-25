"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { ActionForm, Field } from "@/components/forms/action-form";
import { ActionButton } from "@/components/forms/action-button";
import { FormDialog } from "@/components/forms/form-dialog";
import { OptionSelect, QtyInput } from "@/components/forms/inputs";
import { ItemPicker, type PickableItem } from "@/components/forms/item-picker";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { compatibleUnits, formatQty, UNIT_CODES, unitLabel, type UnitCode } from "@/lib/units";
import { addShoppingItem, checkShoppingItem, createShoppingList, removeShoppingItem } from "@/server/actions/kitchen";
import type { ShoppingListDTO } from "@/server/services/shopping";

export function NewListDialog({ trigger, suggestion }: { trigger: ReactNode; suggestion: string }) {
  const router = useRouter();
  return (
    <FormDialog title="Create shopping list" trigger={trigger} param="list">
      {(close) => (
        <ActionForm
          action={createShoppingList}
          submitLabel="Create list"
          onCancel={close}
          onSuccess={({ id }) => {
            router.push(`/shopping/${id}`);
          }}
        >
          <Field name="name" label="List name">
            <Input name="name" defaultValue={suggestion} autoFocus />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function AddItemForm({ listId, items }: { listId: string; items: PickableItem[] }) {
  // Remounting after each save clears the form for the next item.
  const [round, setRound] = useState(0);
  return <AddItemFields key={round} listId={listId} items={items} done={() => setRound((n) => n + 1)} />;
}

function AddItemFields({ listId, items, done }: { listId: string; items: PickableItem[]; done: () => void }) {
  const [item, setItem] = useState<PickableItem>();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState<UnitCode>("PCS");
  return (
    <ActionForm action={addShoppingItem} submitLabel="Add to list" onSuccess={done} inDialog={false}>
      <input type="hidden" name="listId" value={listId} />
      <input type="hidden" name="name" value={item?.name ?? name} />
      {item && <input type="hidden" name="inventoryItemId" value={item.id} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_7rem_7rem]">
        <Field name="name" label="Item" className="col-span-2 sm:col-span-1">
          <ItemPicker
            items={items}
            value={item?.id}
            text={name}
            placeholder="Search or type an item"
            onSelect={(next) => {
              setItem(next);
              setUnit(next.unit);
            }}
            onCreate={(text) => {
              setItem(undefined);
              setName(text);
            }}
          />
        </Field>
        <Field name="quantity" label="Quantity">
          <QtyInput name="quantity" defaultValue="1" />
        </Field>
        <Field name="unit" label="Unit">
          <OptionSelect name="unit" value={unit} onChange={(e) => setUnit(e.target.value as UnitCode)} options={(item ? compatibleUnits(item.unit) : UNIT_CODES).map((u) => ({ value: u, label: unitLabel(u) }))} />
        </Field>
      </div>
    </ActionForm>
  );
}

const SOURCE = { MANUAL: "", LOW_STOCK: "Running low", MEAL_PLAN: "For planned meals" };

export function ListRow({ item }: { item: ShoppingListDTO["items"][number] }) {
  const [, startTransition] = useTransition();
  const [checked, setChecked] = useOptimistic(item.checked);
  const done = checked || item.purchased;
  return (
    <li className="flex items-center gap-1 pr-2 sm:pr-3">
      <label className="flex min-h-13 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pl-4 sm:pl-5">
        <Checkbox
          className="size-5"
          checked={done}
          disabled={item.purchased}
          onCheckedChange={(value) =>
            startTransition(async () => {
              setChecked(value === true);
              const result = await checkShoppingItem({ id: item.id, checked: value === true });
              if (!result.ok) toast.error(result.error);
            })
          }
        />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate font-medium", done && "text-muted-foreground line-through")}>{item.name}</span>
          {(item.purchased || SOURCE[item.source]) && <span className="block text-[0.8rem] text-muted-foreground">{item.purchased ? "Bought" : SOURCE[item.source]}</span>}
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">{formatQty(item.quantity, item.unit)}</span>
      </label>
      {item.purchased ? (
        <span className="size-9 md:size-8" />
      ) : (
        <ActionButton variant="ghost" size="icon-sm" aria-label={`Remove ${item.name}`} action={removeShoppingItem} input={{ id: item.id }}>
          <X />
        </ActionButton>
      )}
    </li>
  );
}
