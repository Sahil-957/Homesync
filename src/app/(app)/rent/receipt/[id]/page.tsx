import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SelectFilter } from "@/components/app/filters";
import { Notice, PageHeader } from "@/components/app/primitives";
import { PrintButton } from "@/components/app/print-button";
import { Button } from "@/components/ui/button";
import { PAYMENT_METHODS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { uuidParam, type SearchParams } from "@/lib/search-params";
import { rupeesInWords } from "@/lib/words";
import { requirePageCtx } from "@/server/context";
import { getRentReceipt } from "@/server/services/rent";

export const metadata: Metadata = { title: "Rent receipt" };

export default async function RentReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const [ctx, { id }, search] = await Promise.all([requirePageCtx(), params, searchParams]);
  const billId = uuidParam(id);
  const receipt = billId ? await getRentReceipt(ctx, billId) : null;
  if (!receipt) notFound();
  const only = receipt.shares.find((s) => s.memberId === uuidParam(search.for));
  const amount = only?.amount ?? receipt.amount;
  const tenant = only?.name ?? receipt.shares.map((s) => s.name).join(" and ");
  const blank = "inline-block min-w-48 border-b border-dotted border-foreground/60";

  return (
    <>
      <div className="print:hidden">
        <PageHeader title="Rent receipt" description="Print it, or save it as a PDF, and ask your landlord to sign.">
          <Button asChild variant="ghost"><Link href="/rent">Back to rent</Link></Button>
          {receipt.shares.length > 1 && <SelectFilter param="for" label="Everyone, full rent" options={receipt.shares.map((s) => ({ value: s.memberId, label: `${s.name}, ${formatPaise(s.amount)}` }))} />}
          <PrintButton />
        </PageHeader>
      </div>
      <article className="mx-auto max-w-2xl rounded-xl border bg-card p-6 text-[0.95rem] leading-7 shadow-card sm:p-10 print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <h2 className="text-center text-xl font-semibold tracking-tight">Rent receipt</h2>
        <p className="mt-6 flex justify-between gap-4 text-sm"><span>Date: {formatDate(receipt.paidDate)}</span><span>Rent due: {formatDate(receipt.dueDate)}</span></p>
        <p className="mt-6">
          Received from <strong>{tenant}</strong> the sum of <strong>{formatPaise(amount)}</strong> ({rupeesInWords(amount)}) towards the rent of{" "}
          {receipt.property ? <strong>{receipt.property}</strong> : <span className={blank} />}, due on {formatDate(receipt.dueDate)}.
        </p>
        <p className="mt-4 text-sm">
          Paid on {formatDate(receipt.paidDate)}{receipt.paymentMethod && ` by ${PAYMENT_METHODS[receipt.paymentMethod] === "UPI" ? "UPI" : PAYMENT_METHODS[receipt.paymentMethod].toLowerCase()}`}{receipt.reference && `, reference ${receipt.reference}`}.
        </p>
        <div className="mt-14 flex flex-wrap items-end justify-between gap-8 text-sm">
          <div className="space-y-1">
            <p>Landlord: {receipt.landlord ? <strong>{receipt.landlord}</strong> : <span className={blank} />}</p>
            <p>Landlord’s PAN: <span className={blank} /></p>
          </div>
          <p className="w-52 border-t border-foreground/60 pt-1 text-center">Landlord’s signature</p>
        </div>
        {receipt.paymentMethod === "CASH" && amount > 500_000 && <p className="mt-10 grid h-20 w-32 place-items-center border border-dashed text-center text-xs text-muted-foreground">Revenue stamp</p>}
      </article>
      <div className="mx-auto max-w-2xl print:hidden">
        <Notice>Claiming house rent allowance? Each of you can print a receipt for your own share. Your employer may also ask for the landlord’s PAN.</Notice>
      </div>
    </>
  );
}
