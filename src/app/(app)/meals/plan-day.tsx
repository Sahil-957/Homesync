"use client";

import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "cn";
import { categoryStyle } from "@/components/app/category-style";
import { TINT } from "@/components/app/hues";
import { ActionForm } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { Suggestions } from "@/components/forms/suggestions";
import { Input } from "@/components/ui/input";
import { MEAL_TYPES } from "@/lib/constants";
import { formatDate, weekdayName } from "@/lib/dates";
import { planDay } from "@/server/actions/kitchen";
import type { MealDTO } from "@/server/services/meals";

type MealType = keyof typeof MEAL_TYPES;
export type DishIdeas = Record<MealType, string[]>;
type Props = { date: string; types: MealType[]; meals: MealDTO[]; ideas: DishIdeas };

/** The quick way to plan: pick or type dish names. Recipes and stock are optional extras on the meal itself. */
export function PlanDayDialog({ trigger, ...props }: Props & { trigger: ReactNode }) {
  return (
    <FormDialog title="What should be cooked?" description={`${weekdayName(props.date)}, ${formatDate(props.date)}`} trigger={trigger}>
      {(close) => <PlanDayForm {...props} close={close} />}
    </FormDialog>
  );
}

const split = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);

function PlanDayForm({ date, types, meals, ideas, close }: Props & { close: () => void }) {
  const open = types.filter((type) => !meals.some((m) => m.mealType === type && m.cooked));
  const [chosen, setChosen] = useState(() => Object.fromEntries(open.map((t) => [t, meals.find((m) => m.mealType === t)?.dishes.map((d) => d.name) ?? []])) as Record<MealType, string[]>);
  const [typing, setTyping] = useState<Partial<Record<MealType, string>>>({});
  const add = (type: MealType, names: string[]) => {
    setChosen((all) => ({ ...all, [type]: [...all[type], ...names.filter((n) => !all[type].some((x) => x.toLowerCase() === n.toLowerCase()))] }));
    setTyping((all) => ({ ...all, [type]: "" }));
  };
  // Whatever is still in the box counts too, so nobody has to press Enter first.
  const payload = Object.fromEntries(open.map((t) => [t, [...chosen[t], ...split(typing[t] ?? "")]]));
  return (
    <ActionForm action={planDay} submitLabel="Save" successMessage="Plan saved" onSuccess={close} onCancel={close}>
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="meals" value={JSON.stringify(payload)} />
      {open.length === 0 && <p className="text-muted-foreground">Everything here is already cooked.</p>}
      {open.map((type) => {
        const taken = chosen[type].map((n) => n.toLowerCase());
        return (
          <fieldset key={type} className="space-y-2 border-b pb-4 last:border-b-0 last:pb-0">
            <legend className="mb-2 text-sm font-semibold">{MEAL_TYPES[type]}</legend>
            {chosen[type].length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {chosen[type].map((name) => (
                  <button key={name} type="button" aria-label={`Remove ${name} from ${MEAL_TYPES[type].toLowerCase()}`} onClick={() => setChosen((all) => ({ ...all, [type]: all[type].filter((n) => n !== name) }))} className={cn("inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[0.82rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50", TINT[categoryStyle(type).hue])}>
                    {name} <X className="size-3.5" aria-hidden />
                  </button>
                ))}
              </div>
            )}
            <Input
              aria-label={`Add a dish for ${MEAL_TYPES[type].toLowerCase()}`}
              placeholder="Type a dish, or pick one below"
              autoComplete="off"
              enterKeyHint="done"
              value={typing[type] ?? ""}
              onChange={(e) => setTyping((all) => ({ ...all, [type]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !typing[type]?.trim()) return;
                e.preventDefault();
                add(type, split(typing[type]!));
              }}
            />
            <Suggestions label={`Ideas for ${MEAL_TYPES[type].toLowerCase()}`} items={ideas[type].filter((n) => !taken.includes(n.toLowerCase())).slice(0, open.length > 2 ? 5 : 8)} onPick={(name) => add(type, [name])} />
          </fieldset>
        );
      })}
    </ActionForm>
  );
}
