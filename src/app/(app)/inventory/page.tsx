import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, Boxes, ListPlus, Plus } from "lucide-react";
import { SearchFilter, SelectFilter } from "@/components/app/filters";
import { categoryStyle } from "@/components/app/category-style";
import { EmptyState, Figure, FigureStrip, LinkTabs, PageHeader, Panel, IconTile } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { namedOptions } from "@/components/forms/options";
import { Button } from "@/components/ui/button";
import { formatDate, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { oneOf, pick, uuidParam, type SearchParams } from "@/lib/search-params";
import { formatQty, unitLabel } from "@/lib/units";
import { addLowStockToList } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { listCategories, listLocations } from "@/server/services/households";
import { listItems, listMovements } from "@/server/services/inventory";
import { ItemDialog } from "./item-dialog";
import { MovementList } from "./movement-list";
import { StockDialog } from "./stock-dialog";
import { StockPill } from "./stock-pill";

export const metadata: Metadata = { title: "Inventory" };

const GROUPS = ["all", "groceries", "supplies", "history", "inactive"] as const;
const STATUSES = [
  { value: "low", label: "Running low" },
  { value: "out", label: "Out of stock" },
  { value: "expiring", label: "Expiring" },
];

export default async function InventoryPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const group = oneOf(params.group, GROUPS, "all");
  const today = todayISO();
  const [active, categories, locations, inactive, movements] = await Promise.all([
    listItems(ctx),
    listCategories(ctx.householdId, "INVENTORY"),
    listLocations(ctx.householdId),
    group === "inactive" ? listItems(ctx, { inactive: true }) : [],
    group === "history" ? listMovements(ctx, { take: 100 }) : [],
  ]);
  const low = active.filter((i) => i.status === "LOW");
  const out = active.filter((i) => i.status === "OUT");
  const restock = [...out, ...low].filter((i) => i.min > 0 || i.lastPurchaseDate);

  const q = pick(params.q)?.toLowerCase();
  const category = uuidParam(params.category);
  const status = pick(params.status);
  const items = (group === "inactive" ? inactive : active).filter(
    (i) =>
      (group !== "groceries" || !i.category.isSupply) &&
      (group !== "supplies" || i.category.isSupply) &&
      (!q || i.name.toLowerCase().includes(q) || i.brand?.toLowerCase().includes(q)) &&
      (!category || i.category.id === category) &&
      (status !== "low" || i.status === "LOW") &&
      (status !== "out" || i.status === "OUT") &&
      (status !== "expiring" || i.expiring),
  );
  const filtered = Boolean(q || category || status);

  return (
    <>
      <PageHeader title="Inventory" description="Groceries and household supplies, with every change on record.">
        <StockDialog items={active} param="stock" trigger={<Button variant="outline"><ArrowLeftRight /> Update stock</Button>} />
        <ItemDialog categories={categories} locations={locations} param="item" trigger={<Button><Plus /> Add item</Button>} />
      </PageHeader>

      <FigureStrip>
        <Figure label="Items" value={active.length} />
        <Figure label="Running low" value={low.length} tone={low.length ? "warn" : undefined} />
        <Figure label="Out of stock" value={out.length} tone={out.length ? "bad" : undefined} />
        <Figure label="Expiring soon" value={active.filter((i) => i.expiring).length} />
      </FigureStrip>

      {restock.length > 0 && group !== "history" && group !== "inactive" && (
        <div className="flex flex-col gap-3 rounded-xl border bg-accent/50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <h2 className="text-[0.95rem] font-semibold">Time to restock</h2>
            <p className="text-[0.82rem] text-muted-foreground">
              {restock.slice(0, 6).map((i) => `${i.name} (${formatQty(i.suggested, i.unit)})`).join(", ")}
              {restock.length > 6 && ` and ${restock.length - 6} more`}
            </p>
          </div>
          <ActionButton size="sm" className="self-start sm:self-auto" action={addLowStockToList} input={{}} successMessage="Added to your shopping list" redirectTo="/shopping"><ListPlus /> Add to list</ActionButton>
        </div>
      )}

      <LinkTabs
        current={group}
        tabs={[
          { value: "all", label: "All", href: "/inventory" },
          { value: "groceries", label: "Groceries", href: "/inventory?group=groceries" },
          { value: "supplies", label: "Supplies", href: "/inventory?group=supplies" },
          { value: "history", label: "Stock history", href: "/inventory?group=history" },
          { value: "inactive", label: "Inactive", href: "/inventory?group=inactive" },
        ]}
      />

      {group === "history" ? (
        <Panel flush>
          {movements.length ? <MovementList movements={movements} showItem /> : <EmptyState icon={ArrowLeftRight} title="No stock changes yet">Purchases, usage and corrections will be listed here.</EmptyState>}
        </Panel>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <SearchFilter placeholder="Search items" />
            <SelectFilter param="category" label="All categories" options={namedOptions(categories)} />
            <SelectFilter param="status" label="Any stock level" options={STATUSES} />
          </div>
          <Panel flush>
            {items.length === 0 ? (
              <EmptyState icon={Boxes} title={filtered ? "No items match" : group === "inactive" ? "No inactive items" : "Nothing here yet"} action={filtered && <Button asChild variant="outline"><Link href="/inventory">Clear filters</Link></Button>}>
                {!filtered && group !== "inactive" && "Add items yourself, or record a grocery purchase and they will be added for you."}
              </EmptyState>
            ) : (
              <ul className="divide-y">
                {items.map((i) => (
                  <li key={i.id} className="flex items-center gap-2 pr-3 hover:bg-muted/60 sm:pr-4">
                    <Link href={`/inventory/${i.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 outline-none focus-visible:bg-muted sm:pl-5">
                      <IconTile {...categoryStyle(i.category.systemKey)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{i.name}</span>
                        <span className="block truncate text-[0.82rem] text-muted-foreground">
                          {[i.category.name, i.location?.name, i.lastPrice !== null && `${formatPaise(i.lastPrice)}/${unitLabel(i.unit)}`, i.expiring && `best before ${formatDate(i.expiryDate)}`].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="flex flex-col items-end gap-1 sm:flex-row-reverse sm:items-center sm:gap-3">
                        <span className="font-semibold whitespace-nowrap tabular-nums">{formatQty(i.stock, i.unit)}</span>
                        <StockPill item={i} today={today} />
                      </span>
                    </Link>
                    {i.active && <StockDialog items={active} item={i} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Update stock of ${i.name}`}><ArrowLeftRight /></Button>} />}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
