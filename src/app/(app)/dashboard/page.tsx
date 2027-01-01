import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Boxes, Check, ChevronRight, CircleCheck, ListChecks, ReceiptText, ShoppingBasket, UserPlus, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { categoryStyle, deliveryStyle, taskStyle } from "@/components/app/category-style";
import { personHue, TINT, type Hue } from "@/components/app/hues";
import { BarList } from "@/components/charts/bar-list";
import { IconTile, Initial, Meter, PageHeader, Panel, PanelLink, personColor, Pill, type Tone } from "@/components/app/primitives";
import { QUICK_ACTIONS } from "@/components/app/nav-items";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { describeDay, formatDays } from "@/lib/attendance";
import { ATTENDANCE, MEAL_TYPES } from "@/lib/constants";
import { diffDays, formatDate, formatDateTime, formatDayMonth, formatMonth, monthOf, relativeDay, todayISO, weekdayName } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { formatDelivered } from "@/lib/units";
import { completeChore, setDeliveryDays, setSetupHidden } from "@/server/actions/house";
import { requirePageCtx } from "@/server/context";
import { getDashboard, type DashboardData } from "@/server/services/dashboard";
import { getHouse, type House } from "@/server/services/house";
import { ownSpend } from "@/server/services/own-expenses";
import { AttendanceButtons } from "../maid/attendance-buttons";
import { SettlementDialog } from "../settlements/settlement-dialog";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requirePageCtx();
  const [d, house, own] = await Promise.all([getDashboard(ctx), getHouse(ctx), ownSpend(ctx, monthOf(todayISO()))]);
  const tiles = houseTiles(d, house);
  const money = d.spent > 0 || d.lastMonthToDate > 0 || d.transfers.length > 0 || d.budget.budget > 0;

  return (
    <>
      <PageHeader title="Dashboard" description={`${weekdayName(d.today)}, ${formatDate(d.today)}`} />

      {!house.setupHidden && <SetupPanel setup={house.setup} />}

      {tiles.length > 1 && (
        <nav aria-label="Your house this month" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((tile) => <HouseTile key={tile.href} {...tile} />)}
        </nav>
      )}

      <nav aria-label="Quick actions" className="grid grid-cols-4 gap-x-1 gap-y-2 rounded-xl border bg-card p-2 shadow-card sm:grid-cols-8">
        {QUICK_ACTIONS.slice(0, 8).map(({ href, short, icon: Icon, hue }) => (
          <Link key={href} href={href} className="flex flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-center text-[0.75rem] leading-tight font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
            <span className={cn("grid size-12 place-items-center rounded-full", TINT[hue])}><Icon className="size-5" aria-hidden /></span>
            {short}
          </Link>
        ))}
      </nav>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <TodayPanel d={d} house={house} />
        <AttentionPanel d={d} house={house} />
      </div>

      {money ? (
        <div className="grid gap-5 lg:grid-cols-5">
          <SpendingPanel d={d} />
          <BalancePanel d={d} members={ctx.members} />
        </div>
      ) : (
        <Panel>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm">No shared spending yet. Add what you buy for the house, and you will see who paid and who owes whom.</p>
            <Button asChild size="sm" variant="outline"><Link href="/expenses?open=expense">Add expense</Link></Button>
          </div>
        </Panel>
      )}

      <Link href="/my-expenses" className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-card outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-5">
        <IconTile icon={Wallet} hue="cyan" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">My expenses</span>
          <span className="block text-[0.82rem] text-muted-foreground">{own ? `Your own spending in ${formatMonth(d.month)}. Only you see it.` : "Track your own spending, like transport and trips. Only you see it."}</span>
        </span>
        {own > 0 && <span className="font-semibold tabular-nums">{formatPaise(own)}</span>}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Two separate columns on wide screens, so no card leaves a gap. On phones they join into one list. */}
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          {d.inventory.total > 0 && <InventoryPanel d={d} />}
          {d.purchases.length > 0 && (
            <Panel className="order-5" title="Recent groceries" flush action={<PanelLink href="/purchases">All purchases</PanelLink>}>
              <ul className="divide-y">
                {d.purchases.map((p) => (
                  <li key={p.id}>
                    <Link href={`/purchases/${p.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60 sm:px-5">
                      <Initial name={p.storeName} />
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
            </Panel>
          )}
        </div>
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          {d.categories.length > 0 && (
            <Panel className="order-4" title="Where the money went" description={formatMonth(d.month)} action={<PanelLink href="/reports">Reports</PanelLink>}>
              <BarList rows={topCategories(d.categories).map(({ key, ...c }) => ({ ...c, ...categoryStyle(key), value: formatPaise(c.amount) }))} />
            </Panel>
          )}
          <Panel className="order-6" title="Recent activity" flush action={<PanelLink href="/notifications?view=activity">All activity</PanelLink>}>
            <ul className="divide-y">
              {d.activity.map((a) => (
                <li key={a.id} className="flex items-start gap-3 px-4 py-2.5 sm:px-5">
                  <Initial name={a.by} hue={personHue(d.members, d.members.find((m) => m.name === a.by)?.id)} className="mt-0.5 size-8 text-[0.8rem]" />
                  <div className="min-w-0">
                    <p className="text-sm">{a.summary}</p>
                    <p className="text-[0.8rem] text-muted-foreground">{a.by}, {formatDateTime(a.at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}

/** What is left to set up. Each step disappears once done, and the list can be closed. */
function SetupPanel({ setup }: { setup: House["setup"] }) {
  const steps = [
    { done: setup.rent, href: "/rent?open=rent", ...categoryStyle("RENT"), title: "House rent", text: "Get reminded before it is due and see every month you paid" },
    { done: setup.electricity, href: "/electricity?open=reading", ...categoryStyle("ELECTRICITY"), title: "Electricity", text: "Note the meter to see units used and the next bill" },
    { done: setup.maid, href: "/maid?open=staff", ...categoryStyle("SALARY"), title: "Your maid", text: "Mark morning and evening, and work out the salary" },
    { done: setup.meals, href: "/meals", ...categoryStyle("DINNER"), title: "Cooking", text: "Choose what to cook and send the list on WhatsApp" },
    { done: setup.kitchen, href: "/kitchen", ...categoryStyle("GROCERIES"), title: "Kitchen shopping", text: "Tap what to buy, like milk, eggs or vegetables, and enter one total" },
    { done: setup.deliveries, href: "/deliveries", ...categoryStyle("MILK"), title: "Milk, water and newspaper", text: "Count what came and pay the right amount" },
    { done: setup.bills, href: "/bills?open=schedule", ...categoryStyle("INTERNET"), title: "Wi-Fi and other bills", text: "Add them once, and each one appears before it is due" },
    { done: setup.members, href: "/settings#members", icon: UserPlus, hue: "blue" as const, title: "The person you live with", text: "Invite them, so both of you see and update the same things" },
  ];
  const left = steps.filter((s) => !s.done);
  if (left.length === 0) return null;
  return (
    <Panel
      title="Set up your home"
      description={left.length === steps.length ? "Start with any of these. Skip what you do not need." : `${steps.length - left.length} of ${steps.length} done. Skip what you do not need.`}
      flush
      action={<ActionButton size="sm" variant="ghost" action={setSetupHidden} input={{ hidden: true }} successMessage="Hidden. You can bring it back in Settings.">Hide</ActionButton>}
    >
      <ul className="divide-y">
        {left.map(({ href, icon, hue, title, text }) => (
          <li key={title}>
            <Link href={href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60 sm:px-5">
              <IconTile icon={icon} hue={hue} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{title}</span>
                <span className="block text-[0.82rem] text-muted-foreground">{text}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

type Tile = { href: string; icon: LucideIcon; hue: Hue; label: string; value: string; hint?: string; tone?: "good" | "warn" | "bad" };

/** One line on how each part of the house stands. Parts nobody has set up are left out. */
function houseTiles(d: DashboardData, house: House): Tile[] {
  const tiles: Tile[] = [];
  const dueText = (date: string) => (date < d.today ? `overdue since ${formatDayMonth(date)}` : `due ${relativeDay(date, d.today)}`);
  const due = (date: string) => dueText(date).replace(/^./, (c) => c.toUpperCase());
  const { rent, electricity: power, chores } = house;

  if (rent) {
    const { next, paidOn } = rent;
    const late = next && next.dueDate < d.today;
    tiles.push({
      href: "/rent", ...categoryStyle("RENT"), label: "Rent",
      ...(next && (late || !paidOn)
        ? { value: formatPaise(next.amount), hint: due(next.dueDate), tone: late ? ("bad" as const) : diffDays(d.today, next.dueDate) <= 3 ? ("warn" as const) : undefined }
        : { value: paidOn ? "Paid" : "Up to date", hint: next ? `Next on ${formatDayMonth(next.dueDate)}` : undefined, tone: "good" as const }),
    });
  }
  if (house.setup.electricity) {
    const { estimate, due: bill, measured, last } = power;
    const about = estimate?.projectedAmount != null ? `About ${formatPaise(Math.round(estimate.projectedAmount / 100) * 100)} next bill` : undefined;
    const soon = bill && diffDays(d.today, bill.dueDate) <= 7;
    tiles.push({
      href: "/electricity", ...categoryStyle("ELECTRICITY"), label: "Electricity",
      ...(bill && (soon || !measured)
        ? { value: `${bill.estimated ? "About " : ""}${formatPaise(bill.amount)}`, hint: due(bill.dueDate), tone: bill.dueDate < d.today ? ("bad" as const) : soon ? ("warn" as const) : undefined }
        : measured && estimate
          ? { value: `${Math.round(estimate.units / 100)} units`, hint: about ?? `Since ${formatDayMonth(estimate.since)}` }
          : { value: "Note the meter", hint: last ? `Last bill was ${Math.round(last.units / 100)} units` : "One more reading to see your use" }),
    });
  }
  if (d.staff[0]) {
    const [{ name, marks, presentDays, off }] = d.staff;
    const one = marks.MORNING ?? marks.EVENING;
    const value = !one ? (off ? "Day off" : "Not marked") : marks.MORNING === marks.EVENING ? ATTENDANCE[one] : `${marks.MORNING ? "Morning" : "Evening"} ${ATTENDANCE[one].toLowerCase()}`;
    tiles.push({
      href: "/maid", ...categoryStyle("SALARY"), label: d.staff.length > 1 ? "Maid" : name, value: marks.MORNING && marks.EVENING && marks.MORNING !== marks.EVENING ? "Came once" : value,
      hint: `${formatDays(presentDays)} ${presentDays > 0 && presentDays <= 1 ? "day" : "days"} this month`, tone: one || off ? undefined : "warn",
    });
  }
  if (house.setup.meals) {
    const next = d.meals.find((m) => !m.cooked);
    tiles.push({ href: d.staff.length ? "/maid" : "/meals", ...categoryStyle("DINNER"), label: "Cooking", value: next ? next.dishes.map((x) => x.name).join(", ") : d.meals.length ? "All cooked" : "Nothing planned", hint: next ? MEAL_TYPES[next.mealType] : d.meals.length ? "for today" : "Choose today’s dishes" });
  }
  if (house.deliveries.length || house.deliveryDue.length) {
    const owed = house.deliveryDue.reduce((sum, x) => sum + x.left, 0);
    tiles.push({
      href: owed ? `/deliveries?month=${house.deliveryDue[0].month}` : "/deliveries", ...categoryStyle("MILK"), label: "Deliveries",
      ...(owed ? { value: formatPaise(Math.round(owed / 100) * 100), hint: `To pay for ${formatMonth(house.deliveryDue[0].month)}`, tone: "warn" as const } : { value: formatPaise(house.deliverySoFar), hint: `${house.deliveries.map((x) => x.name).join(", ")} this month` }),
    });
  }
  if (chores.length) {
    const now = chores.filter((c) => c.due);
    tiles.push({ href: "/chores", icon: ListChecks, hue: "green", label: "Chores", ...(now.length ? { value: `${now.length} to do`, hint: now[0].title, tone: now.some((c) => c.nextDue < d.today) ? ("warn" as const) : undefined } : { value: "All done", hint: `${chores[0].title} ${relativeDay(chores[0].nextDue, d.today)}`, tone: "good" as const }) });
  }
  if (house.setup.bills) {
    const next = d.bills.find((b) => b.type !== "RENT" && b.type !== "ELECTRICITY");
    tiles.push({ href: "/bills", ...categoryStyle("INTERNET"), icon: ReceiptText, label: "Other bills", ...(next ? { value: formatPaise(next.amount), hint: `${next.title}, ${dueText(next.dueDate)}`, tone: next.overdue ? ("bad" as const) : undefined } : { value: "Nothing due", hint: "in the next 30 days", tone: "good" as const }) });
  }
  const { toBuy, spent } = house.kitchen;
  if (toBuy.length || (house.setup.kitchen && !d.inventory.total)) {
    tiles.push({ href: "/kitchen", ...categoryStyle("GROCERIES"), label: "Kitchen", ...(toBuy.length ? { value: `${toBuy.length} to buy`, hint: toBuy.join(", ") } : { value: "Nothing to buy", hint: `${formatPaise(spent)} this month` }) });
  } else if (d.inventory.total) {
    const buy = [...d.inventory.out, ...d.inventory.low];
    tiles.push({ href: buy.length ? "/inventory?status=low" : "/inventory", icon: Boxes, hue: "cyan", label: "Kitchen", ...(buy.length ? { value: `${buy.length} to buy`, hint: buy.map((i) => i.name).join(", ") } : { value: "Well stocked", hint: `${d.inventory.total} items`, tone: "good" as const }) });
  }
  return tiles;
}

const TILE_TONE = { good: "text-ink-green", warn: "text-warning", bad: "text-destructive" };

function HouseTile({ href, icon, hue, label, value, hint, tone }: Tile) {
  return (
    <Link href={href} className="flex min-w-0 flex-col rounded-xl border bg-card p-3.5 shadow-card outline-none hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50">
      <span className="flex items-center gap-2.5">
        <IconTile icon={icon} hue={hue} />
        <span className="min-w-0 truncate text-[0.82rem] text-muted-foreground">{label}</span>
      </span>
      <span className={cn("mt-2.5 line-clamp-2 leading-snug font-semibold tabular-nums sm:text-[1.05rem]", tone && TILE_TONE[tone])}>{value}</span>
      {hint && <span className="mt-0.5 line-clamp-2 text-[0.78rem] text-muted-foreground">{hint}</span>}
    </Link>
  );
}

function topCategories(rows: DashboardData["categories"]) {
  if (rows.length <= 6) return rows;
  return [...rows.slice(0, 5), { key: "OTHER", name: "Everything else", amount: rows.slice(5).reduce((sum, r) => sum + r.amount, 0) }];
}

function SpendingPanel({ d }: { d: DashboardData }) {
  const change = d.lastMonthToDate ? Math.round(((d.spent - d.lastMonthToDate) / d.lastMonthToDate) * 100) : null;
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
          {d.spent > 0 ? d.members.filter((m) => m.paid > 0).map((m) => <div key={m.id} className={cn("rounded-xs first:rounded-l-full last:rounded-r-full", personColor(d.members, m.id))} style={{ flexGrow: m.paid, flexBasis: 0 }} />) : <div className="flex-1 rounded-full bg-secondary" />}
        </div>
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
          {d.members.map((m) => (
            <div key={m.id}>
              <dt className="flex items-center gap-1.5 text-[0.82rem] text-muted-foreground"><span className={cn("size-2.5 rounded-[3px]", personColor(d.members, m.id))} aria-hidden /> Paid by {m.name}</dt>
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
    <Panel className="flex flex-col border-transparent bg-tint-blue shadow-none lg:col-span-2 [&>div]:flex [&>div]:flex-1 [&>div]:flex-col">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-secondary-foreground">Between you</p>
        <PanelLink href="/settlements">Settlements</PanelLink>
      </div>
      {d.transfers.length === 0 ? (
        <div className="my-auto flex items-center gap-3 py-6">
          <CircleCheck className="size-9 text-fill-green" aria-hidden />
          <div>
            <p className="text-lg font-semibold">All settled up</p>
            <p className="text-sm text-secondary-foreground">Nobody owes anything.</p>
          </div>
        </div>
      ) : (
        <ul className="my-auto divide-y divide-primary/15">
          {d.transfers.map((t) => (
            <li key={`${t.fromId}${t.toId}`} className="py-4">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <Initial name={t.fromName} hue={personHue(members, t.fromId)} className="bg-card" /> {t.fromName}
                <ArrowRight className="size-4 text-ink-blue" aria-label="owes" />
                <Initial name={t.toName} hue={personHue(members, t.toId)} className="bg-card" /> {t.toName}
              </p>
              <p className="mt-3 text-4xl font-semibold tracking-tight tabular-nums">{formatPaise(t.amount)}</p>
              <SettlementDialog members={members} today={d.today} from={t.fromId} to={t.toId} amount={t.amount} trigger={<Button className="mt-4">Settle up</Button>} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

type AttentionItem = { key: string; style: { icon: LucideIcon; hue: Hue }; title: string; detail: string; href: string; tag?: { tone: Tone; label: string } };

/** One prioritised list instead of a card per module: overdue first, then what is coming up. */
function attentionItems(d: DashboardData, house: House): AttentionItem[] {
  const dueTag = (date: string): AttentionItem["tag"] => {
    if (date < d.today) return { tone: "bad", label: "Overdue" };
    const when = relativeDay(date, d.today);
    return { tone: date === d.today ? "warn" : "neutral", label: when[0].toUpperCase() + when.slice(1) };
  };
  const dated = [
    ...d.bills.map((b) => ({ date: b.dueDate, item: { key: b.id, style: categoryStyle(b.type), title: b.title, detail: `${formatPaise(b.amount)}${b.estimated ? " estimated" : ""}, due ${formatDate(b.dueDate)}`, href: b.type === "RENT" ? "/rent" : b.type === "ELECTRICITY" ? "/electricity" : "/bills", tag: dueTag(b.dueDate) } })),
    ...d.salaries.map((s) => ({ date: s.dueDate, item: { key: `${s.staffId}${s.month}`, style: categoryStyle("SALARY"), title: `${s.name}’s salary`, detail: `${formatPaise(s.outstanding)} for ${formatMonth(s.month)}`, href: `/maid?staff=${s.staffId}&month=${s.month}`, tag: dueTag(s.dueDate) } })),
    ...house.deliveryDue.map((x) => ({ date: x.dueDate, item: { key: x.id + x.month, style: deliveryStyle(x.kind), title: `${x.name}, ${formatMonth(x.month)}`, detail: `${formatPaise(x.left)} to pay`, href: `/deliveries?month=${x.month}`, tag: dueTag(x.dueDate) } })),
    ...d.tasks.map((t) => ({ date: t.expectedDate ?? "9999-12-31", item: { key: t.id, style: taskStyle(t.category), title: t.title, detail: [t.assignedTo ? `Assigned to ${t.assignedTo.name}` : "Maintenance", t.expectedDate && `by ${formatDate(t.expectedDate)}`].filter(Boolean).join(", "), href: `/maintenance?open=${t.id}`, tag: t.expectedDate ? dueTag(t.expectedDate) : t.priority === "URGENT" || t.priority === "HIGH" ? { tone: "warn" as const, label: t.priority === "URGENT" ? "Urgent" : "High" } : undefined } })),
  ];
  return dated.sort((a, b) => a.date.localeCompare(b.date)).map((x) => x.item);
}

function AttentionPanel({ d, house }: { d: DashboardData; house: House }) {
  const items = attentionItems(d, house);
  const shown = items.slice(0, 6);
  return (
    <Panel title="Needs attention" description="Bills, salary and repairs, soonest first" flush>
      {items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Nothing is due in the next 30 days.</p>
      ) : (
        <ul className="divide-y">
          {shown.map(({ key, style, title, detail, href, tag }) => (
            <li key={key}>
              <Link href={href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/60 sm:px-5">
                <IconTile {...style} />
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

function TodayPanel({ d, house }: { d: DashboardData; house: House }) {
  const chores = house.chores.filter((c) => c.due);
  return (
    <Panel title="Today at home" flush>
      <div className="divide-y">
        {d.staff.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
            <IconTile {...categoryStyle("SALARY")} />
            <p className="min-w-0 flex-1 basis-40">
              <span className="font-medium">{s.name}</span>
              <span className="block text-[0.82rem] text-muted-foreground">{s.marks.MORNING || s.marks.EVENING ? describeDay(s.marks) : "Attendance not marked"}</span>
            </p>
            {s.joined && <AttendanceButtons staffId={s.id} date={d.today} marks={s.marks} visitsPerDay={s.visitsPerDay} />}
          </div>
        ))}
        {d.staff.length === 0 && (
          <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5"><Link href="/maid" className="font-medium text-primary hover:underline">Add your maid</Link> to track attendance and salary.</p>
        )}
        {d.meals.map((m) => (
          <Link key={m.id} href="/meals" className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60 sm:px-5">
            <IconTile {...categoryStyle(m.mealType)} />
            <span className="min-w-0 flex-1">
              <span className="block text-[0.82rem] text-muted-foreground">{MEAL_TYPES[m.mealType]}</span>
              <span className="block truncate font-medium">{m.dishes.map((x) => x.name).join(", ")}</span>
            </span>
            {m.cooked && <Pill tone="good">Cooked</Pill>}
          </Link>
        ))}
        {d.meals.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">No meals planned. <Link href="/meals" className="font-medium text-primary hover:underline">Plan today</Link></p>}
        {house.deliveries.flatMap((x) => {
          const day = x.today;
          if (!day || (!day.usual && !day.quantity)) return [];
          const missed = day.quantity === 0;
          return [
            <div key={x.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <IconTile {...deliveryStyle(x.kind)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{x.name}</span>
                <span className="block text-[0.82rem] text-muted-foreground">{missed ? "Nothing came today" : formatDelivered(day.quantity, x.unitName)}</span>
              </span>
              {day.usual > 0 && (missed || day.quantity === day.usual) && (
                <ActionButton size="sm" variant={missed ? "ghost" : "outline"} action={setDeliveryDays} input={{ deliveryId: x.id, from: d.today, ...(!missed && { quantity: "0" }) }} aria-label={missed ? `${x.name} did come` : `${x.name} did not come`}>{missed ? "Undo" : "Did not come"}</ActionButton>
              )}
            </div>,
          ];
        })}
        {chores.slice(0, 4).map((c) => (
          <div key={c.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <IconTile icon={ListChecks} hue="green" />
            <Link href="/chores" className="min-w-0 flex-1 hover:underline">
              <span className="block truncate font-medium">{c.title}</span>
              <span className="block truncate text-[0.82rem] text-muted-foreground">{[c.assignedTo ? (c.takeTurns ? `${c.assignedTo.name}’s turn` : c.assignedTo.name) : "Whoever is free", c.nextDue < d.today && `since ${formatDayMonth(c.nextDue)}`].filter(Boolean).join(", ")}</span>
            </Link>
            <ActionButton size="sm" variant="outline" action={completeChore} input={{ id: c.id, due: c.nextDue }} successMessage="Done. Nice work." aria-label={`Mark ${c.title} as done`}><Check /> Done</ActionButton>
          </div>
        ))}
        {chores.length > 4 && <p className="px-4 py-2.5 text-[0.82rem] sm:px-5"><Link href="/chores" className="text-primary hover:underline">{chores.length - 4} more chores</Link></p>}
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
    <Panel className="order-3" title="Kitchen and supplies" flush action={<PanelLink href="/inventory">Inventory</PanelLink>}>
      <dl className="grid grid-cols-3 divide-x border-b">
        {[{ label: "Items", value: total, href: "/inventory", tone: "" }, { label: "Running low", value: low.length, href: "/inventory?status=low", tone: "text-warning" }, { label: "Out of stock", value: out.length, href: "/inventory?status=out", tone: "text-destructive" }].map((f) => (
          <Link key={f.label} href={f.href} className="px-4 py-3 hover:bg-muted/60 sm:px-5">
            <dt className="text-[0.8rem] text-muted-foreground">{f.label}</dt>
            <dd className={cn("text-xl font-semibold tabular-nums", f.value > 0 && f.tone)}>{f.value}</dd>
          </Link>
        ))}
      </dl>
      {rows.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground sm:px-5"><Boxes className="size-4" aria-hidden /> {total ? "Everything is well stocked." : "Add what you keep at home to see what is running low."}</p>
      ) : (
        <ul className="divide-y">
          {rows.slice(0, 5).map(({ item, tone, label }) => (
            <li key={item.id}>
              <Link href={`/inventory/${item.id}`} className="flex items-center gap-3 px-4 py-2 hover:bg-muted/60 sm:px-5">
                <IconTile {...categoryStyle(item.category.systemKey)} />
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
