import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight, ChevronLeft, ListPlus, Pencil } from "lucide-react";
import { PriceChart } from "@/components/charts/charts";
import { Figure, FigureStrip, PageHeader, Panel } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { uuidParam } from "@/lib/search-params";
import { formatQty, unitLabel } from "@/lib/units";
import { addItemToList, setItemActive } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { listCategories, listLocations } from "@/server/services/households";
import { getItem, listMovements } from "@/server/services/inventory";
import { getItemPrices } from "@/server/services/purchases";
import { ItemDialog } from "../item-dialog";
import { MovementList } from "../movement-list";
import { StockDialog } from "../stock-dialog";
import { StockPill } from "../stock-pill";

export const metadata: Metadata = { title: "Item" };

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageCtx();
  const id = uuidParam((await params).id);
  const item = id ? await getItem(ctx, id) : null;
  if (!item) notFound();
  const [prices, movements, categories, locations] = await Promise.all([
    getItemPrices(ctx, item.id),
    listMovements(ctx, { itemId: item.id, take: 100 }),
    listCategories(ctx.householdId, "INVENTORY"),
    listLocations(ctx.householdId),
  ]);
  const unit = unitLabel(item.unit);
  const { stats } = prices;

  return (
    <>
      <Link href="/inventory" className="-mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" /> Inventory</Link>
      <PageHeader title={item.name} description={[item.category.name, item.brand, item.location && `kept in ${item.location.name.toLowerCase()}`, item.description].filter(Boolean).join(" · ")}>
        {item.active && <ActionButton variant="ghost" action={addItemToList} input={{ id: item.id }} successMessage="Added to your shopping list"><ListPlus /> Add to list</ActionButton>}
        <ItemDialog item={item} categories={categories} locations={locations} trigger={<Button variant="outline"><Pencil /> Edit</Button>} />
        {item.active ? <StockDialog items={[item]} item={item} trigger={<Button><ArrowLeftRight /> Update stock</Button>} /> : <ActionButton action={setItemActive} input={{ id: item.id, active: true }} successMessage="Item is active again">Reactivate</ActionButton>}
      </PageHeader>

      <FigureStrip>
        <Figure label="In stock" value={formatQty(item.stock, item.unit)} hint={<StockPill item={item} today={todayISO()} />} />
        <Figure label="Alert below" value={item.min ? formatQty(item.min, item.unit) : "Off"} hint={item.min ? `Suggest buying ${formatQty(item.suggested, item.unit)}` : undefined} />
        <Figure label="Last bought" value={formatDate(item.lastPurchaseDate)} hint={item.lastPrice !== null ? `${formatPaise(item.lastPrice)} per ${unit}` : undefined} />
        <Figure label="Expires" value={formatDate(item.expiryDate)} />
      </FigureStrip>

      {stats && (
        <Panel title={`Price per ${unit}`} description={`${prices.history.length} ${prices.history.length === 1 ? "purchase" : "purchases"} recorded`}>
          <dl className="mb-5 grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Figure label="Current" value={formatPaise(stats.current)} hint={stats.change ? `${stats.change > 0 ? "Up" : "Down"} ${Math.abs(stats.change)}%` : undefined} />
            <Figure label="Previous" value={stats.previous !== null ? formatPaise(stats.previous) : "—"} />
            <Figure label="Lowest" value={formatPaise(stats.lowest)} />
            <Figure label="Highest" value={formatPaise(stats.highest)} />
            <Figure label="Average" value={formatPaise(stats.average)} />
          </dl>
          {prices.history.length > 1 && <PriceChart data={prices.history} unit={unit} average={stats.average} />}
          <Table className="mt-4">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-0">Store</TableHead>
                <TableHead className="text-right">Purchases</TableHead>
                <TableHead className="text-right">Latest</TableHead>
                <TableHead className="pr-0 text-right">Average</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {prices.stores.map((s) => (
                <TableRow key={s.store} className="tabular-nums">
                  <TableCell className="pl-0 font-medium">{s.store}</TableCell>
                  <TableCell className="text-right">{s.purchases}</TableCell>
                  <TableCell className="text-right">{formatPaise(s.latest)}<span className="block text-xs text-muted-foreground">{formatDate(s.latestDate)}</span></TableCell>
                  <TableCell className="pr-0 text-right">{formatPaise(s.average)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}

      <Panel title="Stock history" flush>
        {movements.length ? <MovementList movements={movements} /> : <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">No changes recorded yet.</p>}
      </Panel>

      {item.active && (
        <ActionButton variant="ghost" className="text-muted-foreground" action={setItemActive} input={{ id: item.id, active: false }} successMessage="Item deactivated" confirm={{ title: `Deactivate ${item.name}?`, body: "It will no longer appear in lists or alerts. Its history is kept and you can reactivate it.", label: "Deactivate" }}>
          Deactivate this item
        </ActionButton>
      )}
    </>
  );
}
