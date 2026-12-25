import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Boxes, CalendarDays, CircleCheck, KeyRound, ReceiptText, ShoppingBasket, UserPlus, UserRoundCheck, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { BarList } from "@/components/charts/bar-list";
import { Meter, Panel, PanelLink, Pill, type Tone } from "@/components/app/primitives";
import { QUICK_ACTIONS } from "@/components/app/nav-items";
import { Button } from "@/components/ui/button";
import { ATTENDANCE, MEAL_TYPES } from "@/lib/constants";
import { formatDate, formatDateTime, formatMonth, relativeDay, weekdayName } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { requirePageCtx } from "@/server/context";
import { getDashboard, type DashboardData } from "@/server/services/dashboard";
import { AttendanceButtons } from "../maid/attendance-buttons";
import { SettlementDialog } from "../settlements/settlement-dialog";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requirePageCtx();
  const d = await getDashboard(ctx);
  const alone = ctx.members.filter((m) => m.active).length < 2;

  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{ctx.household.name}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {weekdayName(d.today)}, {formatDate(d.today)}
        </p>
      </header>

      {alone && (
        <Panel>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <UserPlus className="size-5 shrink-0 text-primary" aria-hidden />
            <p className="flex-1 text-sm">You’re the only one here. Invite the person you live with so expenses can be split and both of you see the same information.</p>
            <Button asChild size="sm"><Link href="/settings#members">Invite someone</Link></Button>
          </div>
        </Panel>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <SpendingPanel d={d} />
        <BalancePanel d={d} members={ctx.members} />
      </div>

      <nav aria-label="Quick actions" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {QUICK_ACTIONS.map(({ href, label, icon: Icon }) => (
          <Button key={href} asChild variant="outline" size="sm" className="bg-card">
            <Link href={href}><Icon className="text-primary" /> {label}</Link>
          </Button>
        ))}
      </nav>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <AttentionPanel d={d} />
        <TodayPanel d={d} />
        <InventoryPanel d={d} />
        <Panel title="Where the money went" description={formatMonth(d.month)} action={<PanelLink href="/reports">Reports</PanelLink>}>
          {d.categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">No shared spending recorded this month.</p>
          ) : (
            <BarList rows={topCategories(d.categories).map((c) => ({ ...c, value: formatPaise(c.amount) }))} />
          )}
        </Panel>
        <Panel title="Recent groceries" flush action={<PanelLink href="/purchases">All purchases</PanelLink>}>
          {d.purchases.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">No grocery purchases yet.</p>
          ) : (
            <ul className="divide-y">
              {d.purchases.map((p) => (
                <li key={p.id}>
                  <Link href={`/purchases/${p.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60 sm:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.storeName}</span>
                      <span className="block truncate text-[0.82rem] text-muted-foreground">{p.products.join(", ")}</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-medium tabular-nums">{formatPaise(p.total)}</span>
                      <span className="block text-[0.8rem] text-muted-foreground">{formatDate(p.date)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Recent activity" flush action={<PanelLink href="/notifications?view=activity">All activity</PanelLink>}>
          <ul className="divide-y">
            {d.activity.map((a) => (
              <li key={a.id} className="px-4 py-2.5 sm:px-5">
                <p className="text-sm">{a.summary}</p>
                <p className="text-[0.8rem] text-muted-foreground">{a.by}, {formatDateTime(a.at)}</p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

function topCategories(rows: { name: string; amount: number }[]) {
  if (rows.length <= 6) return rows;
  return [...rows.slice(0, 5), { name: "Everything else", amount: rows.slice(5).reduce((sum, r) => sum + r.amount, 0) }];
}

function SpendingPanel({ d }: { d: DashboardData }) {
  const change = d.lastMonthToDate ? Math.round(((d.spent - d.lastMonthToDate) / d.lastMonthToDate) * 100) : null;
  const colors = ["bg-series-1", "bg-series-2", "bg-series-3", "bg-series-4"];
  return (
    <Panel className="lg:col-span-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Spent in {formatMonth(d.month)}</p>
          <p className="mt-0.5 text-4xl font-semibold tracking-tight tabular-nums">{formatPaise(d.spent)}</p>
          {change !== null && change !== 0 && (
            <p className="mt-1 text-[0.82rem] text-muted-foreground">
              {Math.abs(change)}% {change > 0 ? "more" : "less"} than this time last month
            </p>
          )}
        </div>
        <PanelLink href="/expenses">Expenses</PanelLink>
      </div>

      <div className="mt-5">
        <div className="flex h-2.5 gap-0.5" aria-hidden>
          {d.spent > 0 ? d.members.filter((m) => m.paid > 0).map((m) => <div key={m.id} className={cn("rounded-xs first:rounded-l-full last:rounded-r-full", colors[d.members.indexOf(m) % 4])} style={{ flexGrow: m.paid, flexBasis: 0 }} />) : <div className="flex-1 rounded-full bg-secondary" />}
        </div>
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
          {d.members.map((m, i) => (
            <div key={m.id}>
              <dt className="flex items-center gap-1.5 text-[0.82rem] text-muted-foreground"><span className={cn("size-2.5 rounded-[3px]", colors[i % 4])} aria-hidden /> Paid by {m.name}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{formatPaise(m.paid)}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="mt-5 border-t pt-4">
        {d.budget.budget > 0 ? (
          <Link href="/budgets" className="block">
            <div className="mb-2 flex justify-between text-sm">
              <span>{Math.round((d.budget.spent / d.budget.budget) * 100)}% of budget used</span>
              <span className="text-muted-foreground tabular-nums">
                {d.budget.spent > d.budget.budget ? `${formatPaise(d.budget.spent - d.budget.budget)} over` : `${formatPaise(d.budget.budget - d.budget.spent)} left of ${formatPaise(d.budget.budget)}`}
              </span>
            </div>
            <Meter value={d.budget.spent} max={d.budget.budget} label="Monthly budget used" />
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">
            No monthly budget yet. <Link href="/budgets" className="font-medium text-primary hover:underline">Set one</Link> to track how much is left.
          </p>
        )}
      </div>
    </Panel>
  );
}

function BalancePanel({ d, members }: { d: DashboardData; members: { id: string; name: string; active: boolean }[] }) {
  return (
    <Panel className="flex flex-col lg:col-span-2 [&>div]:flex [&>div]:flex-1 [&>div]:flex-col">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-muted-foreground">Between you</p>
        <PanelLink href="/settlements">Settlements</PanelLink>
      </div>
      {d.transfers.length === 0 ? (
        <div className="my-auto flex items-center gap-3 py-6">
          <CircleCheck className="size-6 text-primary" aria-hidden />
          <div>
            <p className="font-semibold">All settled up</p>
            <p className="text-sm text-muted-foreground">Nobody owes anything.</p>
          </div>
        </div>
      ) : (
        <ul className="my-auto divide-y">
          {d.transfers.map((t) => (
            <li key={`${t.fromId}${t.toId}`} className="py-3">
              <p className="flex items-center gap-1.5 text-sm">
                {t.fromName} <ArrowRight className="size-3.5 text-muted-foreground" aria-label="owes" /> {t.toName}
              </p>
              <p className="mt-0.5 text-3xl font-semibold tracking-tight tabular-nums">{formatPaise(t.amount)}</p>
              <SettlementDialog members={members} today={d.today} from={t.fromId} to={t.toId} amount={t.amount} trigger={<Button className="mt-3">Settle up</Button>} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

type AttentionItem = { key: string; icon: LucideIcon; title: string; detail: string; href: string; tag?: { tone: Tone; label: string } };

/** One prioritised list instead of a card per module: overdue first, then what is coming up. */
function attentionItems(d: DashboardData): AttentionItem[] {
  const dueTag = (date: string): AttentionItem["tag"] => (date < d.today ? { tone: "bad", label: "Overdue" } : { tone: "neutral", label: relativeDay(date, d.today) });
  const dated = [
    ...d.bills.map((b) => ({ date: b.dueDate, item: { key: b.id, icon: b.type === "RENT" ? KeyRound : ReceiptText, title: b.title, detail: `${formatPaise(b.amount)}${b.estimated ? " estimated" : ""}, due ${formatDate(b.dueDate)}`, href: b.type === "RENT" ? "/rent" : "/bills", tag: dueTag(b.dueDate) } })),
    ...d.salaries.map((s) => ({ date: s.dueDate, item: { key: `${s.staffId}${s.month}`, icon: UserRoundCheck, title: `${s.name}’s salary`, detail: `${formatPaise(s.outstanding)} for ${formatMonth(s.month)}`, href: `/maid?staff=${s.staffId}&month=${s.month}`, tag: dueTag(s.dueDate) } })),
    ...d.tasks.map((t) => ({ date: t.expectedDate ?? "9999-12-31", item: { key: t.id, icon: Wrench, title: t.title, detail: [t.assignedTo ? `Assigned to ${t.assignedTo.name}` : "Maintenance", t.expectedDate && `by ${formatDate(t.expectedDate)}`].filter(Boolean).join(", "), href: `/maintenance?open=${t.id}`, tag: t.expectedDate ? dueTag(t.expectedDate) : t.priority === "URGENT" || t.priority === "HIGH" ? { tone: "warn" as const, label: t.priority === "URGENT" ? "Urgent" : "High" } : undefined } })),
  ];
  return dated.sort((a, b) => a.date.localeCompare(b.date)).map((x) => x.item);
}

function AttentionPanel({ d }: { d: DashboardData }) {
  const items = attentionItems(d);
  const shown = items.slice(0, 6);
  return (
    <Panel title="Needs attention" description="Bills, salary and maintenance, soonest first" flush>
      {items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Nothing is due in the next 30 days.</p>
      ) : (
        <ul className="divide-y">
          {shown.map(({ key, icon: Icon, title, detail, href, tag }) => (
            <li key={key}>
              <Link href={href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60 sm:px-5">
                <Icon className="size-4.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{title}</span>
                  <span className="block truncate text-[0.82rem] text-muted-foreground">{detail}</span>
                </span>
                {tag && <Pill tone={tag.tone}>{tag.label}</Pill>}
              </Link>
            </li>
          ))}
          {items.length > shown.length && <li className="px-4 py-2.5 text-[0.82rem] text-muted-foreground sm:px-5">and {items.length - shown.length} more in <Link href="/bills" className="text-primary hover:underline">Bills</Link> and <Link href="/maintenance" className="text-primary hover:underline">Maintenance</Link></li>}
        </ul>
      )}
    </Panel>
  );
}

function TodayPanel({ d }: { d: DashboardData }) {
  return (
    <Panel title="Today at home" flush>
      <div className="divide-y">
        {d.staff.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
            <UserRoundCheck className="size-4.5 text-muted-foreground" aria-hidden />
            <p className="min-w-0 flex-1 basis-40">
              <span className="font-medium">{s.name}</span>
              <span className="block text-[0.82rem] text-muted-foreground">{s.status ? ATTENDANCE[s.status] : "Attendance not marked"}</span>
            </p>
            {s.joined && <AttendanceButtons staffId={s.id} date={d.today} status={s.status} compact />}
          </div>
        ))}
        {d.staff.length === 0 && (
          <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5"><Link href="/maid" className="font-medium text-primary hover:underline">Add your maid</Link> to track attendance and salary.</p>
        )}
        {d.meals.map((m) => (
          <Link key={m.id} href="/meals" className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60 sm:px-5">
            <CalendarDays className="size-4.5 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-[0.82rem] text-muted-foreground">{MEAL_TYPES[m.mealType]}</span>
              <span className="block truncate font-medium">{m.dishes.map((x) => x.name).join(", ")}</span>
            </span>
            {m.cooked && <Pill tone="good">Cooked</Pill>}
          </Link>
        ))}
        {d.meals.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">No meals planned. <Link href="/meals" className="font-medium text-primary hover:underline">Plan today</Link></p>}
        {d.missing.length > 0 && (
          <p className="flex items-start gap-3 px-4 py-3 text-sm text-warning sm:px-5">
            <ShoppingBasket className="mt-0.5 size-4.5 shrink-0" aria-hidden />
            <span>Not enough {d.missing.map((m) => m.name).join(", ")} for today’s meals. <Link href="/meals" className="font-medium underline">See what’s missing</Link></span>
          </p>
        )}
      </div>
    </Panel>
  );
}

function InventoryPanel({ d }: { d: DashboardData }) {
  const { total, out, low, expiring } = d.inventory;
  const rows = [
    ...out.map((i) => ({ item: i, tone: "bad" as const, label: "Out" })),
    ...low.map((i) => ({ item: i, tone: "warn" as const, label: "Low" })),
    ...expiring.filter((e) => !out.includes(e) && !low.includes(e)).map((i) => ({ item: i, tone: "warn" as const, label: i.expiryDate! < d.today ? "Expired" : "Expiring" })),
  ];
  return (
    <Panel title="Kitchen and supplies" flush action={<PanelLink href="/inventory">Inventory</PanelLink>}>
      <dl className="grid grid-cols-3 divide-x border-b">
        {[{ label: "Items", value: total, href: "/inventory" }, { label: "Running low", value: low.length, href: "/inventory?status=low" }, { label: "Out of stock", value: out.length, href: "/inventory?status=out" }].map((f) => (
          <Link key={f.label} href={f.href} className="px-4 py-3 hover:bg-muted/60 sm:px-5">
            <dt className="text-[0.8rem] text-muted-foreground">{f.label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{f.value}</dd>
          </Link>
        ))}
      </dl>
      {rows.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground sm:px-5"><Boxes className="size-4" aria-hidden /> {total ? "Everything is well stocked." : "Add what you keep at home to see what is running low."}</p>
      ) : (
        <ul className="divide-y">
          {rows.slice(0, 5).map(({ item, tone, label }) => (
            <li key={item.id}>
              <Link href={`/inventory/${item.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60 sm:px-5">
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                <Pill tone={tone}>{label}</Pill>
              </Link>
            </li>
          ))}
          {rows.length > 5 && <li className="px-4 py-2.5 text-[0.82rem] text-muted-foreground sm:px-5">and {rows.length - 5} more</li>}
        </ul>
      )}
    </Panel>
  );
}
