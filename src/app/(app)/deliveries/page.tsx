import type { Metadata } from "next";
import { Milk, Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { deliveryStyle } from "@/components/app/category-style";
import { ContactButtons } from "@/components/app/contact-buttons";
import { MonthStepper } from "@/components/app/filters";
import { EmptyState, Figure, FigureStrip, IconTile, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import type { Member } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { DELIVERY_KINDS, PAYMENT_METHODS, WEEKDAY_NAMES } from "@/lib/constants";
import { formatDate, formatMonth, isMonth, isoWeekday, monthOf, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pick, type SearchParams } from "@/lib/search-params";
import { formatDelivered } from "@/lib/units";
import { addOneDelivery, deleteDelivery, resumeDelivery, voidDeliveryPayment } from "@/server/actions/house";
import { requirePageCtx } from "@/server/context";
import { countDeliveries, listDeliveries, type DeliveryDTO } from "@/server/services/deliveries";
import { DeliveryDayDialog, DeliveryDialog, PayDeliveryDialog, StopDeliveryDialog, type DeliveryKind } from "./delivery-dialogs";

export const metadata: Metadata = { title: "Deliveries" };

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export default async function DeliveriesPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const today = todayISO();
  const thisMonth = monthOf(today);
  const asked = pick(params.month);
  const month = asked && isMonth(asked) && asked <= thisMonth ? asked : thisMonth;
  const [deliveries, total] = await Promise.all([listDeliveries(ctx, month, today), countDeliveries(ctx)]);
  const left = sum(deliveries.map((d) => Math.max(0, d.left)));

  return (
    <>
      <PageHeader title="Deliveries" description="Milk, water cans, the newspaper and anything else you pay for by the month.">
        <DeliveryDialog today={today} param="delivery" trigger={<Button><Plus /> Add delivery</Button>} />
      </PageHeader>

      {total === 0 ? (
        <Panel>
          <EmptyState
            icon={Milk}
            title="What comes to your door?"
            action={(Object.keys(DELIVERY_KINDS) as DeliveryKind[]).filter((k) => k !== "OTHER").map((kind) => <DeliveryDialog key={kind} kind={kind} today={today} trigger={<Button variant="outline"><Plus /> {DELIVERY_KINDS[kind]}</Button>} />)}
          >
            Say what usually comes and its price. Then only mark the days that were different, and HomeSync adds up the month.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <div className="flex justify-end"><MonthStepper month={month} max={thisMonth} /></div>
          <FigureStrip>
            <Figure label={month === thisMonth ? "So far this month" : `Total for ${formatMonth(month)}`} value={formatPaise(sum(deliveries.map((d) => d.soFar.amount)))} />
            {month === thisMonth && <Figure label="By the end of the month" value={formatPaise(sum(deliveries.map((d) => d.expected.amount)))} hint="If nothing changes" />}
            <Figure label="Paid" value={formatPaise(sum(deliveries.map((d) => d.paid)))} />
            <Figure label="Left to pay" value={formatPaise(left)} tone={left > 0 && month < thisMonth ? "warn" : undefined} />
          </FigureStrip>
          {deliveries.length === 0 && <Panel><p className="text-sm text-muted-foreground">Nothing was being delivered in {formatMonth(month)}.</p></Panel>}
          <div className="grid items-start gap-5 lg:grid-cols-2">
            {deliveries.map((d) => <DeliveryCard key={d.id} delivery={d} month={month} today={today} members={ctx.members} me={ctx.memberId} />)}
          </div>
        </>
      )}
    </>
  );
}

function describeTerms({ now, unitName }: DeliveryDTO): string {
  const price = `${formatPaise(now.unitPrice)} a ${unitName}`;
  if (now.quantity === 0) return `When you ask, ${price}`;
  const days = now.weekdays.length ? now.weekdays.map((d) => WEEKDAY_NAMES[d - 1].slice(0, 3)).join(", ") : "every day";
  return `${formatDelivered(now.quantity, unitName)} ${days}, ${price}`;
}

function DeliveryCard({ delivery: d, month, today, members, me }: { delivery: DeliveryDTO; month: string; today: string; members: Member[]; me: string }) {
  const thisMonth = month === monthOf(today);
  const settled = d.left <= 0 && d.paid > 0;
  return (
    <Panel
      title={<span className="flex items-center gap-3"><IconTile {...deliveryStyle(d.kind)} /><span className="min-w-0"><span className="block">{d.name}</span><span className="block text-[0.8rem] font-normal text-muted-foreground">{describeTerms(d)}</span></span></span>}
      action={!d.running ? <Pill>Stopped {formatDate(d.endDate)}</Pill> : settled ? <Pill tone="good">Paid</Pill> : !thisMonth && d.left > 0 ? <Pill tone="warn">To pay</Pill> : undefined}
    >
      <DeliveryCalendar delivery={d} today={today} />
      <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm tabular-nums">
        <div><dt className="text-[0.8rem] text-muted-foreground">{thisMonth ? "Came so far" : "Came"}</dt><dd className="font-semibold">{formatDelivered(d.soFar.quantity, d.unitName)}</dd></div>
        <div><dt className="text-[0.8rem] text-muted-foreground">Comes to</dt><dd className="font-semibold">{formatPaise(d.soFar.amount)}</dd></div>
        {d.paid > 0 && <div><dt className="text-[0.8rem] text-muted-foreground">Paid</dt><dd className="font-semibold">{formatPaise(d.paid)}</dd></div>}
        {d.paid > 0 && d.left !== 0 && <div><dt className="text-[0.8rem] text-muted-foreground">{d.left > 0 ? "Left" : "Paid ahead"}</dt><dd className="font-semibold">{formatPaise(Math.abs(d.left))}</dd></div>}
      </dl>
      {d.payments.length > 0 && (
        <ul className="mt-3 divide-y border-t text-sm">
          {d.payments.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{formatPaise(p.amount)} on {formatDate(p.date)} by {p.by}, {PAYMENT_METHODS[p.paymentMethod]}</span>
              <ActionButton size="icon-sm" variant="ghost" aria-label="Remove payment" action={voidDeliveryPayment} input={{ id: p.id }} successMessage="Payment removed" confirm={{ title: "Remove this payment?", body: "Its expense also stops counting. Both stay in the activity history.", label: "Remove payment" }}><Trash2 /></ActionButton>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {d.left > 0 && <PayDeliveryDialog delivery={d} month={month} members={members} me={me} today={today} trigger={<Button variant={thisMonth ? "outline" : "default"}>Pay {formatPaise(Math.round(d.left / 100) * 100)}</Button>} />}
        {thisMonth && d.running && d.today && d.now.quantity === 0 && <ActionButton variant="outline" action={addOneDelivery} input={{ id: d.id }} successMessage={`1 ${d.unitName} added for today`}><Plus /> 1 {d.unitName} today</ActionButton>}
        <ContactButtons name={d.vendorName ?? d.name} phone={d.vendorPhone} />
        <span className="ml-auto flex items-center gap-1">
          {d.running ? <StopDeliveryDialog delivery={d} today={today} trigger={<Button size="sm" variant="ghost">Stop</Button>} /> : <ActionButton size="sm" variant="outline" action={resumeDelivery} input={{ id: d.id }} successMessage="Started again">Start again</ActionButton>}
          <DeliveryDialog delivery={d} today={today} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Edit ${d.name}`}><Pencil /></Button>} />
          {d.payments.length === 0 && <ActionButton size="icon-sm" variant="ghost" aria-label={`Remove ${d.name}`} action={deleteDelivery} input={{ id: d.id }} successMessage="Delivery removed" confirm={{ title: `Remove ${d.name}?`, body: "Use this only if you added it by mistake. All its days are removed too. If it has ended, choose Stop instead.", label: "Remove" }}><Trash2 /></ActionButton>}
        </span>
      </div>
    </Panel>
  );
}

/** One square a day. Days that went as usual are quiet, so the different ones stand out. */
function DeliveryCalendar({ delivery, today }: { delivery: DeliveryDTO; today: string }) {
  return (
    <>
      <div className="grid grid-cols-7 gap-1 text-center text-[0.72rem] text-muted-foreground" aria-hidden>
        {WEEKDAY_NAMES.map((name) => <span key={name} className="py-0.5">{name.slice(0, 3)}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {delivery.days.map((day, index) => {
          const ahead = day.date > today;
          const different = day.quantity !== day.usual;
          const missed = different && day.quantity === 0;
          const text = day.quantity > 0 ? new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(day.quantity / 1000) : missed ? "None" : "\u00a0";
          return (
            <DeliveryDayDialog
              key={day.date}
              delivery={{ id: delivery.id, name: delivery.name, unitName: delivery.unitName }}
              day={day}
              trigger={
                <button
                  type="button"
                  aria-label={`${formatDate(day.date)}, ${day.quantity > 0 ? formatDelivered(day.quantity, delivery.unitName) : missed ? "nothing came" : "no delivery"}`}
                  style={index === 0 ? { gridColumnStart: isoWeekday(day.date) } : undefined}
                  className={cn(
                    "flex h-11 w-full flex-col items-center justify-center rounded-lg border border-transparent text-sm leading-tight tabular-nums outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50",
                    missed ? "bg-danger-soft text-danger-soft-foreground" : different && day.usual > 0 ? "bg-warning-soft text-warning-soft-foreground" : day.quantity > 0 && !ahead ? "bg-tint-blue text-ink-blue" : "bg-muted text-muted-foreground",
                    day.date === today && "border-primary",
                  )}
                >
                  <span className="font-medium">{Number(day.date.slice(8))}</span>
                  <span className="text-[0.68rem]">{text}</span>
                </button>
              }
            />
          );
        })}
      </div>
    </>
  );
}
