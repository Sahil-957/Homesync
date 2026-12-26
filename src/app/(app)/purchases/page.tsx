import type { Metadata } from "next";
import Link from "next/link";
import { Plus, ShoppingBasket } from "lucide-react";
import { DateRangeFilter, SearchFilter } from "@/components/app/filters";
import { EmptyState, Notice, PageHeader, Panel, Initial } from "@/components/app/primitives";
import { Button } from "@/components/ui/button";
import { formatDate, formatMonth, isISODate, monthOf } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pick, type SearchParams } from "@/lib/search-params";
import { requirePageCtx } from "@/server/context";
import { listPurchases, type PurchaseListItem } from "@/server/services/purchases";

export const metadata: Metadata = { title: "Purchases" };

const LIMIT = 100;

export default async function PurchasesPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const q = pick(params.q);
  const date = (value: string | undefined) => (value && isISODate(value) ? value : undefined);
  const from = date(pick(params.from));
  const to = date(pick(params.to));
  const filtered = Boolean(q || from || to);
  const purchases = await listPurchases(ctx, { q, from, to, take: LIMIT });
  const months = new Map<string, PurchaseListItem[]>();
  for (const p of purchases) months.set(monthOf(p.date), [...(months.get(monthOf(p.date)) ?? []), p]);
  return (
    <>
      <PageHeader title="Purchases" description="Each grocery bill updates stock, price history and shared expenses together.">
        <Button asChild><Link href="/purchases/new"><Plus /> Add purchase</Link></Button>
      </PageHeader>
      <div className="flex flex-wrap gap-2">
        <SearchFilter placeholder="Search by store or product" />
        <DateRangeFilter from={from} to={to} />
      </div>
      {purchases.length === 0 && (
        <Panel>
          <EmptyState icon={ShoppingBasket} title={filtered ? "No purchases match" : "No purchases yet"} action={!filtered && <Button asChild><Link href="/purchases/new">Add your first purchase</Link></Button>}>
            {!filtered && "Enter the items from a grocery bill. New products are added to your inventory as you go."}
          </EmptyState>
        </Panel>
      )}
      {[...months].map(([month, rows]) => (
        <Panel key={month} title={formatMonth(month)} description={`${rows.length} ${rows.length === 1 ? "purchase" : "purchases"}, ${formatPaise(rows.reduce((s, r) => s + r.total, 0))}`} flush>
          <ul className="divide-y">
            {rows.map((p) => (
              <li key={p.id}>
                <Link href={`/purchases/${p.id}`} className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5">
                  <Initial name={p.storeName} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.storeName}</span>
                    <span className="block truncate text-[0.82rem] text-muted-foreground">{p.products.join(", ")}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold tabular-nums">{formatPaise(p.total)}</span>
                    <span className="block text-[0.8rem] text-muted-foreground">{formatDate(p.date)}, {p.by}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      {purchases.length === LIMIT && <Notice>Showing the latest {LIMIT}. Use the dates above to see older purchases.</Notice>}
    </>
  );
}
