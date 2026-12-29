"use client";

import { useOptimistic, useTransition, type ReactNode } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import type { Visit } from "@/lib/attendance";
import type { ActionResult } from "@/lib/action-result";
import { milliToInput } from "@/lib/units";
import { setDutyDone } from "@/server/actions/home";
import { confirmMeal, undoMeal } from "@/server/actions/kitchen";
import type { MealDTO } from "@/server/services/meals";

/** A line to tick. The whole row is the target, so it works with one thumb. */
function Tick({ done, run, children }: { done: boolean; run: (next: boolean) => Promise<ActionResult<unknown>>; children: ReactNode }) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(done);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={shown}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          setShown(!shown);
          const result = await run(!shown);
          if (!result.ok && result.code !== "NEGATIVE_STOCK") toast.error(result.error);
        })
      }
      className="flex min-h-10 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className={cn("grid size-5.5 shrink-0 place-items-center rounded-full border-2", shown ? "border-fill-green bg-fill-green text-white" : "border-input")}>{shown && <Check className="size-3.5" strokeWidth={3} aria-hidden />}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}

export function DutyTick({ dutyId, date, visit, done, title }: { dutyId: string; date: string; visit: Visit; done: boolean; title: string }) {
  return (
    <Tick done={done} run={(next) => setDutyDone({ dutyId, date, visit, done: next })}>
      <span className={cn("text-sm", done && "text-muted-foreground")}>{title}</span>
    </Tick>
  );
}

/** Ticking a meal marks it cooked and takes its listed ingredients out of stock. */
export function MealTick({ meal, label }: { meal: MealDTO; label: string }) {
  const items = meal.dishes.flatMap((d) => d.ingredients).map((i) => ({ itemId: i.itemId, quantity: milliToInput(i.quantity), unit: i.unit }));
  const cook = (allowNegative: boolean) => confirmMeal({ id: meal.id, items, allowNegative });
  return (
    <Tick
      done={meal.cooked}
      run={async (next) => {
        if (!next) return undoMeal({ id: meal.id });
        const result = await cook(false);
        if (!result.ok && result.code === "NEGATIVE_STOCK") {
          toast.warning(result.error, {
            duration: 12_000,
            action: {
              label: "Mark cooked anyway",
              onClick: async () => {
                const retry = await cook(true);
                if (!retry.ok) toast.error(retry.error);
              },
            },
          });
        }
        return result;
      }}
    >
      <span className="block text-[0.78rem] text-muted-foreground">{label}</span>
      <span className="block text-sm font-medium">{meal.dishes.map((d) => d.name).join(", ")}</span>
    </Tick>
  );
}
