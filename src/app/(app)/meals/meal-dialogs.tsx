"use client";

import { useState, type ReactNode } from "react";
import { ChefHat, Copy, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/forms/action-button";
import { ActionForm, Field, FieldRow, useFieldError } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { OptionSelect, QtyInput } from "@/components/forms/inputs";
import { ItemPicker, type PickableItem } from "@/components/forms/item-picker";
import { labelOptions } from "@/components/forms/options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MEAL_TYPES } from "@/lib/constants";
import { addDays, formatDate, weekdayName } from "@/lib/dates";
import { compatibleUnits, formatQty, milliToInput, unitLabel, type UnitCode } from "@/lib/units";
import { uuid } from "@/lib/uuid";
import { confirmMeal, copyMeal, deleteMeal, saveMeal, undoMeal } from "@/server/actions/kitchen";
import type { MealDTO } from "@/server/services/meals";

type MealType = keyof typeof MEAL_TYPES;
type Dish = MealDTO["dishes"][number];
type IngredientRow = { key: string; itemId: string; quantity: string; unit: UnitCode };
type DishRow = { key: string; name: string; instructions: string; ingredients: IngredientRow[] };

const toRows = (ingredients: Dish["ingredients"]): IngredientRow[] => ingredients.map((i) => ({ key: uuid(), itemId: i.itemId, quantity: milliToInput(i.quantity), unit: i.unit }));

type FormProps = { items: PickableItem[]; known: Dish[]; meal?: MealDTO; date: string; mealType: MealType };

export function MealDialog({ trigger, ...props }: FormProps & { trigger: ReactNode }) {
  return (
    <FormDialog wide title={`${props.meal ? "Edit" : "Plan"} ${MEAL_TYPES[props.mealType].toLowerCase()}`} description={`${weekdayName(props.date)}, ${formatDate(props.date)}`} trigger={trigger}>
      {(close) => <MealForm {...props} close={close} />}
    </FormDialog>
  );
}

function MealForm({ items, known, meal, date, mealType, close }: FormProps & { close: () => void }) {
  const [dishes, setDishes] = useState<DishRow[]>(
    () => meal?.dishes.map((d) => ({ key: uuid(), name: d.name, instructions: d.instructions ?? "", ingredients: toRows(d.ingredients) })) ?? [{ key: uuid(), name: "", instructions: "", ingredients: [] }],
  );
  const update = (key: string, change: Partial<DishRow>) => setDishes((all) => all.map((d) => (d.key === key ? { ...d, ...change } : d)));

  function rename(dish: DishRow, name: string) {
    const match = known.find((k) => k.name.toLowerCase() === name.trim().toLowerCase());
    // Choosing a dish you have cooked before brings its recipe along.
    if (match && dish.ingredients.length === 0) update(dish.key, { name, instructions: dish.instructions || (match.instructions ?? ""), ingredients: toRows(match.ingredients) });
    else update(dish.key, { name });
  }

  const payload = dishes
    .filter((d) => d.name.trim() || d.ingredients.length)
    .map((d) => ({ name: d.name, instructions: d.instructions, ingredients: d.ingredients.filter((i) => i.itemId).map(({ itemId, quantity, unit }) => ({ itemId, quantity, unit })) }));

  return (
    <ActionForm action={saveMeal} submitLabel="Save meal" successMessage="Meal saved" onSuccess={close} onCancel={close}>
      {meal && <input type="hidden" name="id" value={meal.id} />}
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="mealType" value={mealType} />
      <input type="hidden" name="dishes" value={JSON.stringify(payload)} />
      <datalist id="dishes">{known.map((k) => <option key={k.name} value={k.name} />)}</datalist>
      {dishes.map((dish, index) => (
        <fieldset key={dish.key} className="space-y-3 rounded-xl border p-3.5">
          <legend className="sr-only">Dish {index + 1}</legend>
          <div className="flex gap-2">
            <Input aria-label={`Dish ${index + 1} name`} list="dishes" autoComplete="off" value={dish.name} placeholder="Dish name, such as Dal tadka" onChange={(e) => rename(dish, e.target.value)} autoFocus={!meal && index === 0} />
            {dishes.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label={`Remove dish ${index + 1}`} onClick={() => setDishes((all) => all.filter((d) => d.key !== dish.key))}><Trash2 /></Button>}
          </div>
          {dish.ingredients.length > 0 && (
            <ul className="space-y-2">
              {dish.ingredients.map((row) => {
                const item = items.find((i) => i.id === row.itemId);
                const set = (change: Partial<IngredientRow>) => update(dish.key, { ingredients: dish.ingredients.map((i) => (i.key === row.key ? { ...i, ...change } : i)) });
                return (
                  <li key={row.key} className="flex flex-wrap gap-2 sm:flex-nowrap">
                    <div className="min-w-0 flex-1 basis-full sm:basis-auto"><ItemPicker aria-label="Ingredient" items={items} value={row.itemId} onSelect={(i) => set({ itemId: i.id, unit: i.unit })} placeholder="Choose an ingredient" /></div>
                    <QtyInput aria-label="Quantity" className="w-20 flex-1 sm:flex-none" value={row.quantity} onChange={(e) => set({ quantity: e.target.value })} />
                    <div className="w-24"><OptionSelect aria-label="Unit" value={row.unit} onChange={(e) => set({ unit: e.target.value as UnitCode })} options={(item ? compatibleUnits(item.unit) : [row.unit]).map((u) => ({ value: u, label: unitLabel(u) }))} /></div>
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove ingredient" onClick={() => update(dish.key, { ingredients: dish.ingredients.filter((i) => i.key !== row.key) })}><X /></Button>
                  </li>
                );
              })}
            </ul>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => update(dish.key, { ingredients: [...dish.ingredients, { key: uuid(), itemId: "", quantity: "", unit: "G" }] })}><Plus /> Ingredient</Button>
          <Textarea aria-label={`Instructions for dish ${index + 1}`} rows={2} placeholder="Cooking instructions (optional)" value={dish.instructions} onChange={(e) => update(dish.key, { instructions: e.target.value })} />
        </fieldset>
      ))}
      <DishesError />
      <Button type="button" variant="outline" onClick={() => setDishes((all) => [...all, { key: uuid(), name: "", instructions: "", ingredients: [] }])}><Plus /> Another dish</Button>
      <Field name="specialInstructions" label="Special instructions for this meal" optional>
        <Input name="specialInstructions" defaultValue={meal?.specialInstructions ?? ""} placeholder="Less oil, one extra portion" />
      </Field>
    </ActionForm>
  );
}

function DishesError() {
  const error = useFieldError("dishes");
  return error ? <p className="text-[0.82rem] text-destructive">{error}</p> : null;
}

/** Shows one planned meal, with editing, copying and cooking. */
export function MealDetails({ meal, items, known, trigger }: { meal: MealDTO; items: PickableItem[]; known: Dish[]; trigger: ReactNode }) {
  return (
    <FormDialog title={`${MEAL_TYPES[meal.mealType]}, ${formatDate(meal.date)}`} trigger={trigger}>
      {(close) => (
        <>
          <div className="space-y-4 overflow-y-auto px-5 py-4">
            {meal.dishes.map((d) => (
              <div key={d.name}>
                <h3 className="font-semibold">{d.name}</h3>
                {d.instructions && <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">{d.instructions}</p>}
                {d.ingredients.length > 0 && <p className="mt-1">{d.ingredients.map((i) => `${i.name} ${formatQty(i.quantity, i.unit)}`).join(", ")}</p>}
              </div>
            ))}
            {meal.specialInstructions && <p className="rounded-lg bg-muted px-3 py-2">{meal.specialInstructions}</p>}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <CopyMealDialog meal={meal} />
            {meal.cooked ? (
              <ActionButton variant="outline" action={undoMeal} input={{ id: meal.id }} successMessage="Ingredients are back in stock" confirm={{ title: "Mark as not cooked?", body: "Everything this meal used goes back into stock.", label: "Mark as not cooked" }}><Undo2 /> Undo cooked</ActionButton>
            ) : (
              <>
                <ActionButton variant="ghost" size="icon" aria-label="Remove meal" action={deleteMeal} input={{ id: meal.id }} successMessage="Meal removed" confirm={{ title: "Remove this meal?", body: "The plan is deleted. Stock is not affected.", label: "Remove meal" }}><Trash2 /></ActionButton>
                <MealDialog meal={meal} items={items} known={known} date={meal.date} mealType={meal.mealType} trigger={<Button variant="outline"><Pencil /> Edit</Button>} />
                <CookDialog meal={meal} items={items} done={close} />
              </>
            )}
          </div>
        </>
      )}
    </FormDialog>
  );
}

function CopyMealDialog({ meal }: { meal: MealDTO }) {
  return (
    <FormDialog title="Copy this meal" trigger={<Button variant="ghost" className="mr-auto"><Copy /> Copy</Button>}>
      {(close) => (
        <ActionForm action={copyMeal} submitLabel="Copy meal" successMessage="Meal copied" onSuccess={close} onCancel={close}>
          <input type="hidden" name="id" value={meal.id} />
          <FieldRow>
            <Field name="date" label="To date"><Input name="date" type="date" defaultValue={addDays(meal.date, 7)} /></Field>
            <Field name="mealType" label="Meal"><OptionSelect name="mealType" defaultValue={meal.mealType} options={labelOptions(MEAL_TYPES)} /></Field>
          </FieldRow>
        </ActionForm>
      )}
    </FormDialog>
  );
}

function CookDialog({ meal, items, done }: { meal: MealDTO; items: PickableItem[]; done: () => void }) {
  return (
    <FormDialog title="Mark as cooked" description="Check what was actually used. Only this step takes ingredients out of stock." trigger={<Button><ChefHat /> Cooked</Button>}>
      {(close) => (
        <CookForm
          meal={meal}
          items={items}
          close={() => {
            close();
            done();
          }}
        />
      )}
    </FormDialog>
  );
}

function CookForm({ meal, items, close }: { meal: MealDTO; items: PickableItem[]; close: () => void }) {
  const [rows, setRows] = useState(() => toRows(meal.dishes.flatMap((d) => d.ingredients)));
  return (
    <ActionForm
      action={confirmMeal}
      submitLabel="Mark as cooked"
      successMessage={rows.length ? "Cooked. Stock is updated." : "Marked as cooked"}
      onSuccess={close}
      onCancel={close}
      confirmable={{ NEGATIVE_STOCK: { field: "allowNegative", title: "This is more than you have recorded", confirmLabel: "Record it anyway" } }}
    >
      <input type="hidden" name="id" value={meal.id} />
      <input type="hidden" name="items" value={JSON.stringify(rows.map(({ itemId, quantity, unit }) => ({ itemId, quantity: quantity || "0", unit })))} />
      {rows.length === 0 && <p className="text-muted-foreground">This meal has no ingredients listed, so stock will not change.</p>}
      <ul className="space-y-2">
        {rows.map((row) => {
          const item = items.find((i) => i.id === row.itemId);
          return (
            <li key={row.key} className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item?.name ?? "Inactive item"}</span>
                {item && <span className="block text-[0.8rem] text-muted-foreground tabular-nums">{formatQty(item.stock, item.unit)} in stock</span>}
              </span>
              <QtyInput aria-label={`${item?.name} used`} className="w-24 text-right" value={row.quantity} onChange={(e) => setRows((all) => all.map((r) => (r.key === row.key ? { ...r, quantity: e.target.value } : r)))} />
              <span className="w-12 text-sm text-muted-foreground">{unitLabel(row.unit)}</span>
            </li>
          );
        })}
      </ul>
    </ActionForm>
  );
}

/** Plain text to send to the maid, who has no login. */
export function CopyMenuButton({ text }: { text: string }) {
  return (
    <Button
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast.success("Menu copied. Paste it into a message.");
        } catch {
          toast.error("Your browser blocked copying. Use HTTPS or allow clipboard access.");
        }
      }}
    >
      <Copy /> Copy menu
    </Button>
  );
}
