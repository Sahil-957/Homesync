import type { Metadata } from "next";
import { PageHeader } from "@/components/app/primitives";
import { todayISO } from "@/lib/dates";
import { uuidParam, type SearchParams } from "@/lib/search-params";
import { requirePageCtx } from "@/server/context";
import { listCategories } from "@/server/services/households";
import { listItems } from "@/server/services/inventory";
import { listStores } from "@/server/services/purchases";
import { getShoppingList } from "@/server/services/shopping";
import { PurchaseForm } from "../purchase-form";

export const metadata: Metadata = { title: "Add purchase" };

export default async function NewPurchasePage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const listId = uuidParam(params.list);
  const [items, categories, stores, list] = await Promise.all([
    listItems(ctx),
    listCategories(ctx.householdId, "INVENTORY"),
    listStores(ctx),
    listId ? getShoppingList(ctx, listId) : null,
  ]);
  const open = list?.items.filter((i) => !i.purchased) ?? [];
  const ticked = open.filter((i) => i.checked);
  const bought = ticked.length ? ticked : open;
  const active = new Set(items.map((i) => i.id));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Add purchase" description={list && bought.length ? `Filled in from “${list.name}”. Add the prices from your bill.` : "Updates stock, price history and shared expenses in one go."} />
      <PurchaseForm
        members={ctx.members}
        me={ctx.memberId}
        today={todayISO()}
        items={items}
        categories={categories}
        stores={stores}
        startWith={bought.map((i) => ({ itemId: i.inventoryItemId && active.has(i.inventoryItemId) ? i.inventoryItemId : undefined, name: i.name, quantity: i.quantity, unit: i.unit }))}
        shoppingItemIds={bought.length ? bought.map((i) => i.id) : undefined}
      />
    </div>
  );
}
