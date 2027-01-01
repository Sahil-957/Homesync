import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Receipt } from "lucide-react";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/app/primitives";
import { DateRangeFilter, SearchFilter, SelectFilter } from "@/components/app/filters";
import { namedOptions } from "@/components/forms/options";
import { Button } from "@/components/ui/button";
import { isISODate, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { pick, uuidParam, type SearchParams } from "@/lib/search-params";
import { requirePageCtx } from "@/server/context";
import { listExpenses } from "@/server/services/expenses";
import { listCategories } from "@/server/services/households";
import { ExpenseDialog } from "./expense-dialog";
import { ExpenseRow } from "./expense-row";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const today = todayISO();
  const filters = {
    q: pick(params.q),
    categoryId: uuidParam(params.category),
    memberId: uuidParam(params.member),
    scope: params.scope === "SHARED" || params.scope === "INDIVIDUAL" ? (params.scope as "SHARED" | "INDIVIDUAL") : undefined,
    from: isISODate(pick(params.from) ?? "") ? pick(params.from) : undefined,
    to: isISODate(pick(params.to) ?? "") ? pick(params.to) : undefined,
    voided: params.show === "removed",
    page: Number(pick(params.page)) || 1,
  };
  const [result, categories] = await Promise.all([listExpenses(ctx, filters), listCategories(ctx.householdId, "EXPENSE")]);
  const options = { members: ctx.members, me: ctx.memberId, today, categories };
  const filtered = Boolean(filters.q || filters.categoryId || filters.memberId || filters.scope || filters.from || filters.to);
  const pageHref = (page: number) => {
    const next = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    next.set("page", String(page));
    return `/expenses?${next}`;
  };

  return (
    <>
      <PageHeader title="Expenses" description={<>Everything the household has spent, including groceries, bills and salary recorded elsewhere. Your own spending goes in <Link href="/my-expenses" className="font-medium text-primary hover:underline">My expenses</Link>.</>}>
        <ExpenseDialog {...options} param="expense" trigger={<Button><Plus /> Add expense</Button>} />
      </PageHeader>

      <div className="flex flex-wrap gap-2">
        <SearchFilter placeholder="Search expenses" />
        <SelectFilter param="category" label="All categories" options={namedOptions(categories)} />
        <SelectFilter param="member" label="Paid by anyone" options={namedOptions(ctx.members)} />
        <SelectFilter param="scope" label="All types" options={[{ value: "SHARED", label: "Shared" }, { value: "INDIVIDUAL", label: "Personal" }]} />
        <SelectFilter param="show" label="Active" options={[{ value: "removed", label: "Removed" }]} />
        <DateRangeFilter from={filters.from} to={filters.to} />
      </div>

      {filters.voided && <Notice>These expenses were removed. They don’t count towards balances or reports.</Notice>}

      <Panel flush>
        {result.expenses.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title={filtered ? "No expenses match these filters" : filters.voided ? "Nothing has been removed" : "No expenses yet"}
            action={filtered ? <Button asChild variant="outline"><Link href="/expenses">Clear filters</Link></Button> : undefined}
          >
            {!filtered && !filters.voided && "Add your first expense and HomeSync will work out who owes whom."}
          </EmptyState>
        ) : (
          <>
            <div className="flex justify-between border-b px-4 py-2.5 text-[0.82rem] text-muted-foreground sm:px-5">
              <span>{result.count === 1 ? "1 expense" : `${result.count} expenses`}</span>
              <span className="tabular-nums">Total {formatPaise(result.total)}</span>
            </div>
            <ul className="divide-y">
              {result.expenses.map((e) => (
                <li key={e.id}>
                  <ExpenseRow expense={e} {...options} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      {result.pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          <Button asChild={result.page > 1} variant="outline" disabled={result.page <= 1}>
            {result.page > 1 ? <Link href={pageHref(result.page - 1)}>Newer</Link> : "Newer"}
          </Button>
          <span className="text-muted-foreground">
            Page {result.page} of {result.pages}
          </span>
          <Button asChild={result.page < result.pages} variant="outline" disabled={result.page >= result.pages}>
            {result.page < result.pages ? <Link href={pageHref(result.page + 1)}>Older</Link> : "Older"}
          </Button>
        </nav>
      )}
    </>
  );
}
