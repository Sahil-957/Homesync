import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/app/primitives";
import { todayISO } from "@/lib/dates";
import { uuidParam } from "@/lib/search-params";
import { requirePageCtx } from "@/server/context";
import { listCategories } from "@/server/services/households";
import { listItems } from "@/server/services/inventory";
import { getPurchase, listStores } from "@/server/services/purchases";
import { PurchaseForm } from "../../purchase-form";

export const metadata: Metadata = { title: "Edit purchase" };

export default async function EditPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageCtx();
  const id = uuidParam((await params).id);
  const purchase = id ? await getPurchase(ctx, id) : null;
  if (!purchase) notFound();
  if (purchase.voided) redirect(`/purchases/${purchase.id}`);
  const [active, inactive, categories, stores] = await Promise.all([
    listItems(ctx),
    listItems(ctx, { inactive: true }),
    listCategories(ctx.householdId, "INVENTORY"),
    listStores(ctx),
  ]);
  const used = new Set(purchase.items.map((i) => i.itemId));
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Edit purchase" description="Stock changes by the difference, and the linked expense is updated." />
      <PurchaseForm members={ctx.members} me={ctx.memberId} today={todayISO()} items={[...active, ...inactive.filter((i) => used.has(i.id))]} categories={categories} stores={stores} purchase={purchase} />
    </div>
  );
}
