"use client";

import { useState } from "react";
import { ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatQty, type UnitCode } from "@/lib/units";

export type PickableItem = { id: string; name: string; unit: UnitCode; stock: number; lastPrice: number | null };

type Props = {
  items: PickableItem[];
  value?: string;
  /** Shown when the choice is a new product rather than an existing item. */
  text?: string;
  onSelect: (item: PickableItem) => void;
  onCreate?: (name: string) => void;
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

export function ItemPicker({ items, value, text, onSelect, onCreate, placeholder = "Choose an item", ...aria }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = items.find((i) => i.id === value);
  const label = selected?.name ?? text;
  const typed = query.trim();
  const exact = items.some((i) => i.name.toLowerCase() === typed.toLowerCase());
  const choose = (action: () => void) => {
    action();
    setOpen(false);
    setQuery("");
  };
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="h-11 w-full justify-between border-input bg-card px-3 text-base font-normal md:h-9 md:text-sm" {...aria}>
          <span className={cn("truncate", !label && "text-muted-foreground")}>{label || placeholder}</span>
          <ChevronsUpDown className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search items" value={query} onValueChange={setQuery} />
          <CommandList>
            {!onCreate && <CommandEmpty>No items found.</CommandEmpty>}
            <CommandGroup>
              {items.map((item) => (
                <CommandItem key={item.id} value={`${item.name} ${item.id}`} onSelect={() => choose(() => onSelect(item))} className="min-h-10 md:min-h-8">
                  <span className="flex-1 truncate">{item.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{formatQty(item.stock, item.unit)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            {onCreate && typed && !exact && (
              <CommandGroup forceMount>
                <CommandItem forceMount value={`create ${typed}`} onSelect={() => choose(() => onCreate(typed))} className="min-h-10 md:min-h-8">
                  <Plus /> Add “{typed}” as a new item
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
