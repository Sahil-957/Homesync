import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Paperclip, Pencil, Trash2 } from "lucide-react";
import { Notice, PageHeader, Panel } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PAYMENT_METHODS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { uuidParam } from "@/lib/search-params";
import { formatQty, unitLabel } from "@/lib/units";
import { voidPurchase } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { getPurchase } from "@/server/services/purchases";

export const metadata: Metadata = { title: "Purchase" };

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePageCtx();
  const id = uuidParam((await params).id);
  const p = id ? await getPurchase(ctx, id) : null;
  if (!p) notFound();
  return (
    <>
      <Link href="/purchases" className="-mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" /> Purchases</Link>
      <PageHeader title={p.storeName} description={`${formatDate(p.date)}. Paid by ${p.by}, ${PAYMENT_METHODS[p.paymentMethod]}.`}>
        {!p.voided && (
          <>
            <ActionButton
              variant="ghost"
              action={voidPurchase}
              input={{ id: p.id }}
              redirectTo="/purchases"
              successMessage="Purchase removed"
              confirm={{ title: "Remove this purchase?", body: "Its items come back out of stock and its expense stops counting. The record is kept for your history.", label: "Remove purchase" }}
              override={{ code: "NEGATIVE_STOCK", title: "Some of this has already been used", label: "Remove anyway", input: { id: p.id, allowNegative: true } }}
            >
              <Trash2 /> Remove
            </ActionButton>
            <Button asChild variant="outline"><Link href={`/purchases/${p.id}/edit`}><Pencil /> Edit</Link></Button>
          </>
        )}
      </PageHeader>
      {p.voided && <Notice tone="warn">This purchase was removed. It no longer affects stock, prices or balances.</Notice>}
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="Items" flush>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 sm:pl-5">Product</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Price</TableHead>
                <TableHead className="pr-4 text-right sm:pr-5">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.items.map((i) => (
                <TableRow key={i.id} className="tabular-nums">
                  <TableCell className="pl-4 whitespace-normal sm:pl-5"><Link href={`/inventory/${i.itemId}`} className="font-medium hover:underline">{i.name}</Link>{i.brand && <span className="block text-xs text-muted-foreground">{i.brand}</span>}</TableCell>
                  <TableCell className="text-right">{formatQty(i.quantity, i.unit)}</TableCell>
                  <TableCell className="hidden text-right sm:table-cell">{formatPaise(i.unitPrice)}/{unitLabel(i.unit)}</TableCell>
                  <TableCell className="pr-4 text-right font-medium sm:pr-5">{formatPaise(i.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <dl className="space-y-1.5 border-t px-4 py-4 text-sm tabular-nums sm:px-5 [&>div]:flex [&>div]:justify-between">
            {(p.discount > 0 || p.extraCharges > 0) && <div className="text-muted-foreground"><dt>Items</dt><dd>{formatPaise(p.itemsTotal)}</dd></div>}
            {p.discount > 0 && <div className="text-muted-foreground"><dt>Discount</dt><dd>−{formatPaise(p.discount)}</dd></div>}
            {p.extraCharges > 0 && <div className="text-muted-foreground"><dt>Delivery, tax or tip</dt><dd>{formatPaise(p.extraCharges)}</dd></div>}
            <div className="text-base font-semibold"><dt>Total</dt><dd>{formatPaise(p.total)}</dd></div>
          </dl>
        </Panel>
        <div className="space-y-5">
          <Panel title="Split">
            <ul className="space-y-2 text-sm">
              {p.expense.splits.map((s) => <li key={s.memberId} className="flex justify-between"><span>{s.name}</span><span className="tabular-nums">{formatPaise(s.amount)}</span></li>)}
            </ul>
            <p className="mt-3 text-[0.82rem] text-muted-foreground">Recorded once in Expenses under {p.expense.category.name}.</p>
          </Panel>
          {(p.expense.attachments.length > 0 || p.notes) && (
            <Panel title="Receipt and notes">
              {p.expense.attachments.map((a) => <a key={a.id} href={`/api/files/${a.versionId}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-primary hover:underline"><Paperclip className="size-4" aria-hidden /> {a.name}</a>)}
              {p.notes && <p className="mt-2 text-sm whitespace-pre-wrap">{p.notes}</p>}
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
