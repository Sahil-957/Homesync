import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, ChevronLeft, ListPlus, ShoppingBasket, ShoppingCart } from "lucide-react";
import { EmptyState, PageHeader, Panel } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { uuidParam } from "@/lib/search-params";
import { addLowStockToList, setShoppingListStatus } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { listItems } from "@/server/services/inventory";
import { getShoppingList } from "@/server/services/shopping";
import { AddItemForm, ListRow } from "../shopping-client";

export const metadata: Metadata = { title: "Shopping list" };

export default async function ShoppingListPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageCtx();
  const id = uuidParam((await params).id);
  const list = id ? await getShoppingList(ctx, id) : null;
  if (!list) notFound();
  const items = await listItems(ctx);
  const open = list.items.filter((i) => !i.purchased);
  const ticked = open.filter((i) => i.checked).length;
  const groups = [...new Set(list.items.map((i) => i.category))].sort((a, b) => Number(a === "Other") - Number(b === "Other") || a.localeCompare(b));
  return (
    <>
      <Link href="/shopping" className="-mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" /> Shopping lists</Link>
      <PageHeader title={list.name} description={list.items.length ? `${list.items.length - open.length + ticked} of ${list.items.length} done` : undefined}>
        {list.status === "ACTIVE" && <ActionButton variant="outline" action={addLowStockToList} input={{ listId: list.id }} successMessage="Low-stock items added"><ListPlus /> Add low stock</ActionButton>}
        <ActionButton variant="ghost" action={setShoppingListStatus} input={{ id: list.id, status: "ARCHIVED" as const }} redirectTo="/shopping" successMessage="List archived" confirm={{ title: "Archive this list?", body: "It will no longer appear in your shopping lists.", label: "Archive list" }}><Archive /> Archive</ActionButton>
        {open.length > 0 && <Button asChild><Link href={`/purchases/new?list=${list.id}`}><ShoppingBasket /> Record purchase</Link></Button>}
      </PageHeader>
      {list.status === "ACTIVE" && <Panel><AddItemForm listId={list.id} items={items} /></Panel>}
      {list.items.length === 0 ? (
        <Panel><EmptyState icon={ShoppingCart} title="This list is empty">Add items above, or bring in everything that is running low.</EmptyState></Panel>
      ) : (
        groups.map((group) => (
          <Panel key={group} title={group} flush>
            <ul className="divide-y">{list.items.filter((i) => i.category === group).map((i) => <ListRow key={i.id} item={i} />)}</ul>
          </Panel>
        ))
      )}
    </>
  );
}
