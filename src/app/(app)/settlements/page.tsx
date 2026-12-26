import type { Metadata } from "next";
import { ArrowRight, CircleCheck, HandCoins, Plus, Trash2 } from "lucide-react";
import { ContributionChart } from "@/components/charts/charts";
import { personHue } from "@/components/app/hues";
import { EmptyState, Initial, PageHeader, Panel, PersonDot, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PAYMENT_METHODS } from "@/lib/constants";
import { formatDate, monthEnd, monthOf, monthStart, shiftMonth, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { voidSettlement } from "@/server/actions/money";
import { requirePageCtx } from "@/server/context";
import { financialReport } from "@/server/services/reports";
import { getBalances, listSettlements } from "@/server/services/settlements";
import { SettlementDialog } from "./settlement-dialog";

export const metadata: Metadata = { title: "Settlements" };

const balanceText = (net: number) => (net === 0 ? "Settled" : net > 0 ? `Gets ${formatPaise(net)}` : `Owes ${formatPaise(-net)}`);
/** What someone has already sent or received, in words, so no amount needs a minus sign. */
const settledText = (net: number) => (net === 0 ? "" : net > 0 ? `, sent ${formatPaise(net)}` : `, received ${formatPaise(-net)}`);

export default async function SettlementsPage() {
  const ctx = await requirePageCtx();
  const today = todayISO();
  const month = monthOf(today);
  const [balances, history, report] = await Promise.all([
    getBalances(ctx),
    listSettlements(ctx),
    financialReport(ctx, { from: monthStart(shiftMonth(month, -5)), to: monthEnd(month) }),
  ]);
  const canSettle = ctx.members.filter((m) => m.active).length > 1;

  return (
    <>
      <PageHeader title="Settlements" description="Who owes whom, after counting every expense and every settlement.">
        {canSettle && <SettlementDialog members={ctx.members} today={today} trigger={<Button><Plus /> Record settlement</Button>} />}
      </PageHeader>

      {balances.transfers.length === 0 ? (
        <Panel>
          <div className="flex items-center gap-3">
            <CircleCheck className="size-8 shrink-0 text-fill-green" aria-hidden />
            <div>
              <p className="text-lg font-semibold">All settled up</p>
              <p className="text-sm text-muted-foreground">Nobody owes anything right now.</p>
            </div>
          </div>
        </Panel>
      ) : (
        balances.transfers.map((t) => (
          <Panel key={`${t.fromId}${t.toId}`} className="border-transparent bg-tint-blue shadow-none">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 font-medium">
                  <Initial name={t.fromName} hue={personHue(ctx.members, t.fromId)} className="bg-card" />
                  {t.fromName}
                  <ArrowRight className="size-4 text-ink-blue" aria-label="owes" />
                  <Initial name={t.toName} hue={personHue(ctx.members, t.toId)} className="bg-card" />
                  {t.toName}
                </p>
                <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums">{formatPaise(t.amount)}</p>
              </div>
              <SettlementDialog members={ctx.members} today={today} from={t.fromId} to={t.toId} amount={t.amount} trigger={<Button>Settle up</Button>} />
            </div>
          </Panel>
        ))
      )}

      <Panel title="How the balance adds up" description="All time, including personal expenses one person paid for another." flush>
        <ul className="divide-y sm:hidden">
          {balances.members.map((m) => (
            <li key={m.memberId} className="px-4 py-3 tabular-nums">
              <p className="flex justify-between gap-3 font-medium"><span className="flex items-center gap-2"><PersonDot members={ctx.members} id={m.memberId} /> {m.name}</span><span>{balanceText(m.net)}</span></p>
              <p className="mt-0.5 text-[0.82rem] text-muted-foreground">Paid {formatPaise(m.paid)}, share {formatPaise(m.share)}{settledText(m.settlementsSent - m.settlementsReceived)}</p>
            </li>
          ))}
        </ul>
        <Table className="hidden sm:table">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-5">Person</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Their share</TableHead>
              <TableHead className="text-right">Settled</TableHead>
              <TableHead className="pr-4 text-right sm:pr-5">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {balances.members.map((m) => (
              <TableRow key={m.memberId} className="tabular-nums">
                <TableCell className="pl-4 font-medium sm:pl-5"><span className="flex items-center gap-2"><PersonDot members={ctx.members} id={m.memberId} /> {m.name}</span></TableCell>
                <TableCell className="text-right">{formatPaise(m.paid)}</TableCell>
                <TableCell className="text-right">{formatPaise(m.share)}</TableCell>
                <TableCell className="text-right">{formatPaise(m.settlementsSent - m.settlementsReceived)}</TableCell>
                <TableCell className="pr-4 text-right font-medium sm:pr-5">
                  {balanceText(m.net)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <Panel title="Monthly contributions" description="Shared expenses paid by each person in the last six months.">
        <ContributionChart members={report.members} months={report.months} />
      </Panel>

      <Panel title="Settlement history" flush>
        {history.length === 0 ? (
          <EmptyState icon={HandCoins} title="No settlements yet">When one of you pays the other back, record it here.</EmptyState>
        ) : (
          <ul className="divide-y">
            {history.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {s.from} paid {s.to}
                  </p>
                  <p className="truncate text-[0.82rem] text-muted-foreground">
                    {[formatDate(s.date), PAYMENT_METHODS[s.paymentMethod], s.reference, s.notes].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {s.voided && <Pill>Removed</Pill>}
                <p className={`font-semibold tabular-nums ${s.voided ? "text-muted-foreground line-through" : ""}`}>{formatPaise(s.amount)}</p>
                {!s.voided && (
                  <ActionButton
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove settlement of ${formatPaise(s.amount)}`}
                    action={voidSettlement}
                    input={{ id: s.id }}
                    successMessage="Settlement removed"
                    confirm={{ title: "Remove this settlement?", body: `The ${formatPaise(s.amount)} will be owed again. The entry stays in the history, marked as removed.`, label: "Remove settlement" }}
                  >
                    <Trash2 />
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
