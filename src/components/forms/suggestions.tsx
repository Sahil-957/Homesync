"use client";

import { Plus } from "lucide-react";

/** Tappable ideas under a text field, so common things need no typing. */
export function Suggestions({ label, items, onPick }: { label: string; items: string[]; onPick: (item: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item} type="button" onClick={() => onPick(item)} className="inline-flex h-8 items-center gap-1 rounded-full border bg-card px-2.5 text-[0.8rem] text-secondary-foreground outline-none hover:border-primary/40 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50">
          <Plus className="size-3 text-muted-foreground" aria-hidden /> {item}
        </button>
      ))}
    </div>
  );
}
