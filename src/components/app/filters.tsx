"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { OptionSelect } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMonth, shiftMonth } from "@/lib/dates";

/** Filters live in the address, so they survive refresh, sharing and the back button. */
function useFilter() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, startTransition] = useTransition();
  const set = (values: Record<string, string>) => {
    const next = new URLSearchParams(search);
    next.delete("page");
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    startTransition(() => router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false }));
  };
  return { get: (key: string) => search.get(key) ?? "", set, pending };
}

export function SearchFilter({ placeholder, param = "q" }: { placeholder: string; param?: string }) {
  const { get, set, pending } = useFilter();
  const [text, setText] = useState(get(param));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div className="relative min-w-0 flex-1 basis-full sm:basis-52">
      {pending ? (
        <Loader2 className="absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
      ) : (
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      )}
      <Input
        type="search"
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-9"
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => set({ [param]: value.trim() }), 300);
        }}
      />
    </div>
  );
}

export function SelectFilter({ param, label, options }: { param: string; label: string; options: { value: string; label: string }[] }) {
  const { get, set } = useFilter();
  return (
    <div className="min-w-0 flex-1 basis-[calc(50%-0.25rem)] sm:flex-none sm:basis-auto">
      <OptionSelect aria-label={label} value={get(param)} empty={label} options={options} onChange={(event) => set({ [param]: event.target.value })} />
    </div>
  );
}

/** Either end can be left open, which means no limit on that side. */
export function DateRangeFilter({ from = "", to = "" }: { from?: string; to?: string }) {
  const { set } = useFilter();
  return (
    <div className="flex min-w-0 basis-full items-center gap-2 text-sm sm:basis-auto">
      <Input type="date" aria-label="From date" className="min-w-0 flex-1" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value, to, period: "" })} />
      <span className="text-muted-foreground">to</span>
      <Input type="date" aria-label="To date" className="min-w-0 flex-1" value={to} min={from || undefined} onChange={(e) => set({ from, to: e.target.value, period: "" })} />
    </div>
  );
}

export function MonthStepper({ month, max, param = "month" }: { month: string; max?: string; param?: string }) {
  const { set } = useFilter();
  return (
    <div className="flex items-center rounded-lg border bg-card">
      <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => set({ [param]: shiftMonth(month, -1) })}>
        <ChevronLeft />
      </Button>
      <span className="min-w-20 text-center text-sm font-medium tabular-nums">{formatMonth(month)}</span>
      <Button variant="ghost" size="icon" aria-label="Next month" disabled={max !== undefined && month >= max} onClick={() => set({ [param]: shiftMonth(month, 1) })}>
        <ChevronRight />
      </Button>
    </div>
  );
}
