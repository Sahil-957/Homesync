"use client";

import { useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { Check, Loader2, MessageCircle, Minus, Plus, ShoppingBasket, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { categoryStyle } from "@/components/app/category-style";
import { TINT, type Hue } from "@/components/app/hues";
import { EmptyState, Panel } from "@/components/app/primitives";
import { FormDialog } from "@/components/forms/form-dialog";
import type { Member } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action-result";
import { FOOD_GROUPS, formatNeed, knownFood, nudge, parseNeeds, raise, sameFood, shoppingMessage, withTap, type Need, type Taps } from "@/lib/kitchen";
import { whatsAppHref } from "@/lib/phone";
import { milliToInput } from "@/lib/units";
import { changeNeeds, checkShoppingItem, removeShoppingItem, setNeedQuantity } from "@/server/actions/kitchen";
import type { NeedDTO } from "@/server/services/kitchen";
import { BuyForm } from "./buy-form";

type Change =
  | { type: "add"; needs: Need[] }
  | { type: "drop"; name: string }
  | { type: "remove"; id: string }
  | { type: "tick"; id: string; checked: boolean }
  | { type: "quantity"; id: string; quantity: number };

/** Shown until the saved copy arrives, so a tap never has to wait. */
const isNew = (id: string) => id.startsWith("new:");

function apply(list: NeedDTO[], change: Change): NeedDTO[] {
  switch (change.type) {
    case "add":
      return [
        ...list.map((x) => {
          const again = change.needs.find((n) => sameFood(x.name, n.name));
          return again ? { ...x, ...raise(x, again), checked: false } : x;
        }),
        ...change.needs.filter((n) => !list.some((x) => sameFood(x.name, n.name))).map((n) => ({ ...n, id: `new:${n.name}`, checked: false })),
      ];
    case "drop":
      return list.filter((n) => !sameFood(n.name, change.name));
    case "remove":
      return list.filter((n) => n.id !== change.id);
    case "tick":
      return list.map((n) => (n.id === change.id ? { ...n, checked: change.checked } : n));
    case "quantity":
      return list.map((n) => (n.id === change.id ? { ...n, quantity: change.quantity } : n));
  }
}

type Result = ActionResult<unknown>;
const offline = (): Result => ({ ok: false, code: "NETWORK", error: "Could not reach HomeSync. Check your connection and try again." });

/** Collects quick taps: whatever is tapped while one save is on its way goes out together in the next. */
function useTaps() {
  const waiting = useRef<{ taps: Taps; saved: Promise<Result> } | null>(null);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  return (kind: "add" | "drop", text: string): Promise<Result> => {
    if (!waiting.current) {
      const batch = { taps: { add: [], drop: [] } as Taps, saved: Promise.resolve(offline()) };
      batch.saved = last.current.then(() => {
        waiting.current = null;
        return changeNeeds({ add: batch.taps.add.join(","), drop: batch.taps.drop }).catch(offline);
      });
      last.current = batch.saved;
      waiting.current = batch;
    }
    waiting.current.taps = withTap(waiting.current.taps, kind, text);
    return waiting.current.saved;
  };
}

type Props = {
  needs: NeedDTO[];
  cooking: { dishes: string[]; foods: string[] };
  own: string[];
  members: Member[];
  me: string;
  today: string;
  month: string;
  children: ReactNode;
};

export function KitchenBoard({ needs: saved, cooking, own, members, me, today, month, children }: Props) {
  const [needs, change] = useOptimistic(saved, apply);
  const [saving, startTransition] = useTransition();
  const tap = useTaps();
  const run = (next: Change, action: () => Promise<Result>) =>
    startTransition(async () => {
      change(next);
      const result = await action().catch(offline);
      // One message, however many taps went out together.
      if (!result.ok) toast.error(result.error, { id: result.code });
    });

  const picker = {
    needs,
    cooking,
    own,
    onAdd: (text: string) => run({ type: "add", needs: parseNeeds(text) }, () => tap("add", text)),
    onDrop: (name: string) => run({ type: "drop", name }, () => tap("drop", name)),
  };
  const left = needs.filter((n) => !n.checked);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <div className="min-w-0 space-y-5">
        <Panel
          title={<span className="flex items-center gap-2">To buy {saving && <Loader2 className="size-3.5 animate-spin text-muted-foreground" role="img" aria-label="Saving" />}</span>}
          description={needs.length ? (left.length ? `${left.length} ${left.length === 1 ? "thing" : "things"} left` : "Everything is ticked") : undefined}
          flush
          action={
            left.length > 0 && (
              <Button asChild size="sm" variant="outline">
                <a href={whatsAppHref(null, shoppingMessage(left))} target="_blank" rel="noreferrer" aria-label="Send the list on WhatsApp"><MessageCircle className="text-ink-green" /> Send list</a>
              </Button>
            )
          }
        >
          {needs.length === 0 ? (
            <EmptyState icon={ShoppingBasket} title="Nothing to buy">Running out of milk, eggs or vegetables? Tap them once and they wait here until someone goes shopping.</EmptyState>
          ) : (
            <ul className="divide-y">
              {needs.map((need) => (
                <NeedRow
                  key={need.id}
                  need={need}
                  onTick={(checked) => run({ type: "tick", id: need.id, checked }, () => checkShoppingItem({ id: need.id, checked }))}
                  onQuantity={(quantity) => run({ type: "quantity", id: need.id, quantity }, () => setNeedQuantity({ id: need.id, quantity: milliToInput(quantity) }))}
                  onRemove={() => run({ type: "remove", id: need.id }, () => removeShoppingItem({ id: need.id }))}
                />
              ))}
            </ul>
          )}
          {/* Stays above the phone menu while the list scrolls. */}
          <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 flex gap-2 rounded-b-xl border-t bg-card px-4 py-3 sm:px-5 lg:static">
            <FormDialog title="What do you need?" param="add" tapFirst trigger={<Button variant={needs.length ? "outline" : "default"} className="flex-1 lg:hidden"><Plus /> Add things</Button>}>
              {(close) => (
                <>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4"><Picker {...picker} /></div>
                  <div className="border-t bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <Button className="w-full" onClick={close}>{needs.length ? `Done, ${needs.length} to buy` : "Done"}</Button>
                  </div>
                </>
              )}
            </FormDialog>
            <FormDialog title="What did you buy?" description="One total for everything is enough. It is saved as one expense." param="bought" trigger={<Button variant={needs.length ? "default" : "outline"} className="flex-1"><Check /> Bought</Button>}>
              {(close) => <BuyForm needs={needs.filter((n) => !isNew(n.id))} members={members} me={me} today={today} month={month} close={close} />}
            </FormDialog>
          </div>
        </Panel>
        {children}
      </div>
      <Panel title="What do you need?" description="Tap to add it. Tap again to take it off." className="hidden lg:block"><Picker {...picker} /></Panel>
    </div>
  );
}

function NeedRow({ need, onTick, onQuantity, onRemove }: { need: NeedDTO; onTick: (checked: boolean) => void; onQuantity: (quantity: number) => void; onRemove: () => void }) {
  const saving = isNew(need.id);
  const less = nudge(need, false);
  return (
    <li className="flex items-center gap-1 pr-2 sm:pr-3">
      <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pl-4 sm:pl-5">
        <Checkbox className="size-5" checked={need.checked} disabled={saving} onCheckedChange={(value) => onTick(value === true)} />
        <span className={cn("line-clamp-2 min-w-0 font-medium break-words", need.checked && "text-muted-foreground line-through")}>{need.name}</span>
      </label>
      <div className="flex items-center" role="group" aria-label={`How much ${need.name}`}>
        <Button variant="ghost" size="icon-sm" aria-label={`Less ${need.name}`} disabled={saving || less === null} onClick={() => less !== null && onQuantity(less)}><Minus /></Button>
        <span className="min-w-13 text-center text-sm tabular-nums">{formatNeed(need.quantity, need.unit)}</span>
        <Button variant="ghost" size="icon-sm" aria-label={`More ${need.name}`} disabled={saving} onClick={() => onQuantity(nudge(need, true)!)}><Plus /></Button>
      </div>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${need.name}`} disabled={saving} className="text-muted-foreground" onClick={onRemove}><X /></Button>
    </li>
  );
}

type PickerProps = { needs: NeedDTO[]; cooking: Props["cooking"]; own: string[]; onAdd: (text: string) => void; onDrop: (name: string) => void };

/** Everything that can be added with one tap, and a box for the rest. */
function Picker({ needs, cooking, own, onAdd, onDrop }: PickerProps) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const chips = (names: string[], hue: Hue) => (
    <div className="flex flex-wrap gap-1.5">
      {names.map((name) => {
        const on = needs.some((n) => sameFood(n.name, name));
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            onClick={() => (on ? onDrop(name) : onAdd(name))}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-[0.84rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9",
              on ? ["border-transparent", TINT[hue]] : "bg-card text-secondary-foreground hover:border-primary/40 hover:bg-accent",
            )}
          >
            {on ? <Check className="size-3.5" aria-hidden /> : <Plus className="size-3.5 text-muted-foreground" aria-hidden />} {name}
          </button>
        );
      })}
    </div>
  );
  const groups = all ? FOOD_GROUPS : FOOD_GROUPS.slice(0, 3);
  // Typed things stay tappable too, so they can be taken off in the same place.
  const typed = needs.filter((n) => !knownFood(n.name) && !own.some((o) => sameFood(o, n.name))).map((n) => n.name);

  return (
    <div className="space-y-5">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (parseNeeds(text).length === 0) return;
          onAdd(text);
          setText("");
        }}
      >
        <Input aria-label="Type what you need" placeholder="Or type: onion 2 kg, eggs 6" autoComplete="off" enterKeyHint="done" maxLength={400} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="outline" disabled={!text.trim()}>Add</Button>
      </form>

      {cooking.foods.length > 0 ? (
        <Group style={categoryStyle("DINNER")} title="For what is being cooked" note={`${cooking.dishes.join(", ")}, today and tomorrow`}>{chips(cooking.foods, categoryStyle("DINNER").hue)}</Group>
      ) : (
        cooking.dishes.length === 0 && (
          <p className="text-[0.82rem] text-muted-foreground"><Link href="/meals" className="font-medium text-primary hover:underline">Choose what to cook</Link> today or tomorrow, and what it needs is suggested here.</p>
        )
      )}
      {own.length + typed.length > 0 && <Group style={{ icon: ShoppingBasket, hue: "cyan" }} title="You also buy">{chips([...own, ...typed], "cyan")}</Group>}
      {groups.map((g) => <Group key={g.key} style={categoryStyle(g.key)} title={g.title}>{chips(g.foods.map((f) => f.name), categoryStyle(g.key).hue)}</Group>)}
      {!all && <Button variant="ghost" size="sm" className="-ml-2 text-primary" onClick={() => setAll(true)}>Rice, dal, oil, masala, fruit and more</Button>}
    </div>
  );
}

function Group({ style: { icon: Icon, hue }, title, note, children }: { style: ReturnType<typeof categoryStyle>; title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <span className={cn("grid size-6 shrink-0 place-items-center rounded-md", TINT[hue])}><Icon className="size-3.5" aria-hidden /></span>
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      {note && <p className="-mt-1 mb-2 text-[0.8rem] text-muted-foreground">{note}</p>}
      {children}
    </section>
  );
}
