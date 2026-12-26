import type { Metadata } from "next";
import Link from "next/link";
import { Tags } from "lucide-react";
import { cn } from "cn";
import { SearchFilter } from "@/components/app/filters";
import { EmptyState, PageHeader, Panel } from "@/components/app/primitives";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pick, type SearchParams } from "@/lib/search-params";
import { unitLabel } from "@/lib/units";
import { requirePageCtx } from "@/server/context";
import { getPriceOverview } from "@/server/services/purchases";

export const metadata: Metadata = { title: "Prices" };

export default async function PricesPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const q = pick(params.q)?.toLowerCase();
  const rows = (await getPriceOverview(ctx)).filter((r) => !q || r.name.toLowerCase().includes(q));
  return (
    <>
      <PageHeader title="Prices" description="What you have paid for each product, per unit. Open one for its chart and a comparison of stores." />
      <div className="flex"><SearchFilter placeholder="Search products" /></div>
      <Panel flush>
        {rows.length === 0 ? (
          <EmptyState icon={Tags} title={q ? "No products match" : "No prices yet"}>{!q && "Prices build up as you record grocery purchases."}</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 sm:pl-5">Product</TableHead>
                <TableHead className="text-right">Current</TableHead>
                <TableHead className="text-right">Change</TableHead>
                <TableHead className="hidden text-right md:table-cell">Previous</TableHead>
                <TableHead className="hidden text-right md:table-cell">Lowest</TableHead>
                <TableHead className="hidden text-right md:table-cell">Highest</TableHead>
                <TableHead className="pr-4 text-right sm:pr-5">Average</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.itemId} className="tabular-nums">
                  <TableCell className="pl-4 whitespace-normal sm:pl-5">
                    <Link href={`/inventory/${r.itemId}`} className="font-medium hover:underline">{r.name}</Link>
                    <span className="block text-xs text-muted-foreground">{formatDate(r.lastDate)}, {r.count === 1 ? "1 purchase" : `${r.count} purchases`}</span>
                  </TableCell>
                  <TableCell className="text-right font-medium">{formatPaise(r.current)}<span className="font-normal text-muted-foreground">/{unitLabel(r.unit)}</span></TableCell>
                  <TableCell className={cn("text-right", r.change && (r.change > 0 ? "text-warning" : "text-ink-green"))}>{r.change === null ? "—" : r.change === 0 ? "Same" : `${r.change > 0 ? "+" : "−"}${Math.abs(r.change)}%`}</TableCell>
                  <TableCell className="hidden text-right md:table-cell">{r.previous === null ? "—" : formatPaise(r.previous)}</TableCell>
                  <TableCell className="hidden text-right md:table-cell">{formatPaise(r.lowest)}</TableCell>
                  <TableCell className="hidden text-right md:table-cell">{formatPaise(r.highest)}</TableCell>
                  <TableCell className="pr-4 text-right sm:pr-5">{formatPaise(r.average)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}
