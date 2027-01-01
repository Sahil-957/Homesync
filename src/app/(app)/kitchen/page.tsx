import type { Metadata } from "next";
import Link from "next/link";
import { Undo2 } from "lucide-react";
import { categoryStyle } from "@/components/app/category-style";
import { TOOLS } from "@/components/app/nav-items";
import { IconTile, PageHeader, Panel, PanelLink } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { formatDate, formatMonth, monthOf, relativeDay, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { undoBuy } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { getKitchen } from "@/server/services/kitchen";
import { KitchenBoard } from "./kitchen-board";

export const metadata: Metadata = { title: "Kitchen" };

export default async function KitchenPage() {
  const ctx = await requirePageCtx();
  const today = todayISO();
  const { needs, spent, recent, cooking, own } = await getKitchen(ctx, today);
  const when = (date: string) => (date === today || relativeDay(date, today) === "yesterday" ? relativeDay(date, today).replace(/^./, (c) => c.toUpperCase()) : formatDate(date));
  return (
    <>
      <PageHeader title="Kitchen" description="Tap what you need, tick it off at the shop, and enter one total." />
      <KitchenBoard needs={needs} cooking={cooking} own={own} members={ctx.members} me={ctx.memberId} today={today}>
        {recent.length > 0 && (
          <Panel title="Bought lately" description={spent ? `${formatPaise(spent)} on groceries in ${formatMonth(monthOf(today))}` : `No groceries yet in ${formatMonth(monthOf(today))}`} flush action={<PanelLink href="/expenses">Expenses</PanelLink>}>
            <ul className="divide-y">
              {recent.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                  <IconTile {...categoryStyle("GROCERIES")} />
                  <span className="min-w-0 flex-1">
                    {r.purchaseId ? <Link href={`/purchases/${r.purchaseId}`} className="line-clamp-2 font-medium hover:underline">{r.title}</Link> : <span className="line-clamp-2 font-medium">{r.title}</span>}
                    <span className="block text-[0.82rem] text-muted-foreground">{when(r.date)}, paid by {r.by}</span>
                  </span>
                  <span className="font-medium tabular-nums">{formatPaise(r.amount)}</span>
                  {r.canUndo && (
                    <ActionButton size="icon-sm" variant="ghost" className="-mr-1.5 text-muted-foreground" aria-label={`Undo ${r.title}`} action={undoBuy} input={{ id: r.id }} successMessage="Back on your list" confirm={{ title: "Undo this purchase?", body: `The ${formatPaise(r.amount)} expense is removed and ${r.title} goes back on your list.`, label: "Undo purchase" }}><Undo2 /></ActionButton>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </KitchenBoard>
      <nav aria-label="More kitchen tools" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.82rem] text-muted-foreground">
        <span>Want to track exact stock and prices?</span>
        {TOOLS.map(({ href, label }) => <Link key={href} href={href} className="py-1 font-medium text-primary hover:underline">{label}</Link>)}
      </nav>
    </>
  );
}
