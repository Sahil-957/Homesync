import type { Metadata } from "next";
import Link from "next/link";
import { ListPlus, Plus, ShoppingCart } from "lucide-react";
import { EmptyState, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { formatDate, formatDayMonth, todayISO } from "@/lib/dates";
import { addLowStockToList } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { listShoppingLists } from "@/server/services/shopping";
import { NewListDialog } from "./shopping-client";

export const metadata: Metadata = { title: "Shopping lists" };

export default async function ShoppingPage() {
  const ctx = await requirePageCtx();
  const lists = await listShoppingLists(ctx);
  return (
    <>
      <PageHeader title="Shopping lists" description="Tick things off at the store, then turn the list into a purchase.">
        <ActionButton variant="outline" action={addLowStockToList} input={{}} successMessage="Low-stock items are on your current list"><ListPlus /> Add low stock</ActionButton>
        <NewListDialog suggestion={`Shopping, ${formatDayMonth(todayISO())}`} trigger={<Button><Plus /> New list</Button>} />
      </PageHeader>
      <Panel flush>
        {lists.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="No shopping lists yet">Start one yourself, or add everything that is running low with one tap.</EmptyState>
        ) : (
          <ul className="divide-y">
            {lists.map((l) => (
              <li key={l.id}>
                <Link href={`/shopping/${l.id}`} className="flex items-center gap-3 px-4 py-3.5 outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{l.name}</span>
                    <span className="block text-[0.82rem] text-muted-foreground">{formatDate(todayISO(new Date(l.createdAt)))}</span>
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">{l.total === 0 ? "Empty" : `${l.done} of ${l.total} done`}</span>
                  {l.status === "COMPLETED" && <Pill tone="good">Bought</Pill>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
