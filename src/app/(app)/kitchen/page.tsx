import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, Undo2 } from "lucide-react";
import { categoryStyle } from "@/components/app/category-style";
import { MonthStepper } from "@/components/app/filters";
import { TOOLS } from "@/components/app/nav-items";
import { IconTile, PageHeader, Panel } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { dayLabel, formatMonth, monthOf, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pastMonth, type SearchParams } from "@/lib/search-params";
import { undoBuy } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { getKitchen } from "@/server/services/kitchen";
import { EarlierPurchase } from "./buy-form";
import { KitchenBoard } from "./kitchen-board";

export const metadata: Metadata = { title: "Kitchen" };

export default async function KitchenPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const today = todayISO();
  const month = pastMonth(params.month, today);
  const { needs, spent, bought, cooking, own } = await getKitchen(ctx, today, month);
  const people = { members: ctx.members, me: ctx.memberId, today, month };
  return (
    <>
      <PageHeader title="Kitchen" description="Tap what you need, tick it off at the shop, and enter one total." />
      <KitchenBoard needs={needs} cooking={cooking} own={own} {...people}>
        <Panel title="Bought" description={spent ? `${formatPaise(spent)} on groceries` : `No groceries in ${formatMonth(month)}`} flush action={<MonthStepper month={month} max={monthOf(today)} />}>
          {bought.length > 0 && (
            <ul className="divide-y border-b">
              {bought.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                  <IconTile {...categoryStyle("GROCERIES")} />
                  <span className="min-w-0 flex-1">
                    {r.purchaseId ? <Link href={`/purchases/${r.purchaseId}`} className="line-clamp-2 font-medium hover:underline">{r.title}</Link> : <span className="line-clamp-2 font-medium">{r.title}</span>}
                    <span className="block text-[0.82rem] text-muted-foreground">{dayLabel(r.date, today)}, paid by {r.by}</span>
                  </span>
                  <span className="font-medium tabular-nums">{formatPaise(r.amount)}</span>
                  {r.canUndo && (
                    <ActionButton
                      size="icon-sm" variant="ghost" className="-mr-1.5 text-muted-foreground" aria-label={`Undo ${r.title}`} action={undoBuy} input={{ id: r.id }}
                      successMessage={r.fromList ? "Back on your list" : "Purchase removed"}
                      confirm={{ title: "Undo this purchase?", body: r.fromList ? `The ${formatPaise(r.amount)} expense is removed and ${r.title} goes back on your list.` : `The ${formatPaise(r.amount)} expense is removed. Your list does not change.`, label: "Undo purchase" }}
                    ><Undo2 /></ActionButton>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
            <p className="text-[0.82rem] text-muted-foreground">Bought something before today?</p>
            <EarlierPurchase {...people} trigger={<Button size="sm" variant="outline"><CalendarPlus /> Add an earlier purchase</Button>} />
          </div>
        </Panel>
      </KitchenBoard>
      <nav aria-label="More kitchen tools" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.82rem] text-muted-foreground">
        <span>Want to track exact stock and prices?</span>
        {TOOLS.map(({ href, label }) => <Link key={href} href={href} className="py-1 font-medium text-primary hover:underline">{label}</Link>)}
      </nav>
    </>
  );
}
