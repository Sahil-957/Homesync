import type { Metadata } from "next";
import { MonthStepper } from "@/components/app/filters";
import { categoryStyle } from "@/components/app/category-style";
import { IconTile, Meter, PageHeader, Panel } from "@/components/app/primitives";
import { Button } from "@/components/ui/button";
import { formatMonth, isMonth, monthOf, shiftMonth, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pick, type SearchParams } from "@/lib/search-params";
import { requirePageCtx } from "@/server/context";
import { getBudgetStatus, type BudgetLine } from "@/server/services/budgets";
import { BudgetDialog } from "./budget-dialog";

export const metadata: Metadata = { title: "Budgets" };

const remaining = ({ budget, spent }: BudgetLine) => (spent > budget ? `${formatPaise(spent - budget)} over` : `${formatPaise(budget - spent)} left`);

export default async function BudgetsPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const current = monthOf(todayISO());
  const requested = pick(params.month) ?? current;
  const month = isMonth(requested) ? requested : current;
  const { overall, categories } = await getBudgetStatus(ctx, month);
  const canEdit = ctx.role === "ADMIN";
  const planned = categories.reduce((sum, c) => sum + c.budget, 0);

  return (
    <>
      <PageHeader title="Budgets" description="Limits for shared spending. Personal expenses are not counted.">
        <MonthStepper month={month} max={shiftMonth(current, 12)} />
      </PageHeader>

      <Panel>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">Whole household, {formatMonth(month)}</p>
            <p className="mt-0.5 text-3xl font-semibold tracking-tight tabular-nums">{formatPaise(overall.spent)}</p>
            <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
              {overall.budget ? `of ${formatPaise(overall.budget)}, ${remaining(overall)}` : "spent, with no overall budget set"}
            </p>
          </div>
          {canEdit && <BudgetDialog month={month} categoryId={null} name="Household" amount={overall.budget} trigger={<Button variant="outline">{overall.budget ? "Change" : "Set budget"}</Button>} />}
        </div>
        {overall.budget > 0 && <div className="mt-4"><Meter value={overall.spent} max={overall.budget} label="Household budget used" /></div>}
        {overall.budget > 0 && planned > overall.budget && (
          <p className="mt-3 text-sm text-warning">Category budgets add up to {formatPaise(planned)}, which is more than the household budget.</p>
        )}
      </Panel>

      <Panel title="By category" flush>
        <ul className="divide-y">
          {categories.map((c) => (
            <li key={c.categoryId} className="flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5">
              <IconTile {...categoryStyle(c.key)} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-medium">{c.name}</span>
                  <span className="shrink-0 text-sm tabular-nums">
                    {formatPaise(c.spent)}
                    {c.budget > 0 && <span className="text-muted-foreground"> of {formatPaise(c.budget)}</span>}
                  </span>
                </div>
                {c.budget > 0 && (
                  <>
                    <div className="mt-2"><Meter value={c.spent} max={c.budget} label={`${c.name} budget used`} /></div>
                    <p className={`mt-1 text-[0.8rem] ${c.spent > c.budget ? "text-destructive" : "text-muted-foreground"}`}>{remaining(c)}</p>
                  </>
                )}
              </div>
              {canEdit && <BudgetDialog month={month} categoryId={c.categoryId} name={c.name} amount={c.budget} trigger={<Button variant="ghost" size="sm" aria-label={`${c.budget ? "Change" : "Set"} the ${c.name} budget`}>{c.budget ? "Change" : "Set"}</Button>} />}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
