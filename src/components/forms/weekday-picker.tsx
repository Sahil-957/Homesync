"use client";

import { cn } from "cn";
import { WEEKDAY_NAMES } from "@/lib/constants";

/** Seven toggles, Monday to Sunday, as 1 to 7. */
export function WeekdayPicker({ label, value, onChange, hint }: { label: string; value: number[]; onChange: (days: number[]) => void; hint?: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[0.82rem] font-medium">{label}</legend>
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAY_NAMES.map((name, i) => {
          const on = value.includes(i + 1);
          return (
            <button key={name} type="button" aria-pressed={on} aria-label={name} onClick={() => onChange(on ? value.filter((d) => d !== i + 1) : [...value, i + 1])} className={cn("h-10 rounded-lg border text-[0.8rem] text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-8", on && "border-primary/40 bg-accent font-medium text-accent-foreground")}>
              {name.slice(0, 3)}
            </button>
          );
        })}
      </div>
      {hint && <p className="mt-1.5 text-[0.78rem] text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}
