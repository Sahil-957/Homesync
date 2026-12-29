import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, CopyPlus, ListPlus, Plus } from "lucide-react";
import { cn } from "cn";
import { categoryStyle } from "@/components/app/category-style";
import { INK, TINT } from "@/components/app/hues";
import { PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { MEAL_TYPES } from "@/lib/constants";
import { addDays, eachDay, formatDate, formatDayMonth, isISODate, startOfWeek, todayISO, weekdayName } from "@/lib/dates";
import { pick, type SearchParams } from "@/lib/search-params";
import { mealLine } from "@/lib/visit-message";
import { formatQty } from "@/lib/units";
import { addMissingToList, repeatLastWeek } from "@/server/actions/kitchen";
import { requirePageCtx } from "@/server/context";
import { listItems } from "@/server/services/inventory";
import { getRequirements, listDishIdeas, listKnownDishes, listMeals, type MealDTO } from "@/server/services/meals";
import { CopyMenuButton, MealDetails } from "./meal-dialogs";
import { PlanDayDialog } from "./plan-day";

export const metadata: Metadata = { title: "Meals" };

const TYPES = Object.keys(MEAL_TYPES) as (keyof typeof MEAL_TYPES)[];

function menuText(meals: MealDTO[]): string {
  const days = [...new Set(meals.map((m) => m.date))];
  return days
    .map((day) => [`${weekdayName(day)}, ${formatDate(day)}`, ...meals.filter((m) => m.date === day).map(mealLine)].join("\n"))
    .join("\n\n");
}

export default async function MealsPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const today = todayISO();
  const requested = pick(params.week);
  const from = startOfWeek(requested && isISODate(requested) ? requested : today);
  const to = addDays(from, 6);
  // Past meals that were never marked as cooked should not drive the shopping list.
  const needFrom = from < today ? today : from;
  const [meals, before, needs, items, known, ideas] = await Promise.all([
    listMeals(ctx, from, to),
    listMeals(ctx, addDays(from, -7), addDays(from, -1)),
    needFrom <= to ? getRequirements(ctx, needFrom, to) : [],
    listItems(ctx),
    listKnownDishes(ctx),
    listDishIdeas(ctx),
  ]);
  const find = (date: string, type: string) => meals.find((m) => m.date === date && m.mealType === type);
  const missing = needs.filter((n) => n.missingMilli > 0);
  const upcoming = meals.filter((m) => m.date >= today && !m.cooked);
  const thisWeek = from === startOfWeek(today);
  const canRepeat = before.some((m) => addDays(m.date, 7) >= today && !find(addDays(m.date, 7), m.mealType));

  return (
    <>
      <PageHeader title="Meals" description={`${formatDayMonth(from)} to ${formatDate(to)}`}>
        {canRepeat && <ActionButton variant="outline" action={repeatLastWeek} input={{ from }} successMessage="Empty days filled from the week before"><CopyPlus /> Repeat last week</ActionButton>}
        {upcoming.length > 0 && <CopyMenuButton text={menuText(upcoming)} />}
        <div className="flex items-center rounded-lg border bg-card">
          <Button asChild variant="ghost" size="icon"><Link href={`/meals?week=${addDays(from, -7)}`} aria-label="Previous week"><ChevronLeft /></Link></Button>
          {thisWeek ? <span className="px-1 text-sm font-medium">This week</span> : <Link href="/meals" className="px-1 text-sm font-medium text-primary hover:underline">Go to today</Link>}
          <Button asChild variant="ghost" size="icon"><Link href={`/meals?week=${addDays(from, 7)}`} aria-label="Next week"><ChevronRight /></Link></Button>
        </div>
      </PageHeader>

      <Panel flush>
        <div className="hidden grid-cols-[7rem_repeat(4,1fr)] border-b text-[0.8rem] font-medium text-muted-foreground md:grid">
          <span className="px-5 py-2.5">Day</span>
          {TYPES.map((t) => { const { icon: Icon, hue } = categoryStyle(t); return <span key={t} className="flex items-center gap-1.5 border-l px-3 py-2.5"><Icon className={cn("size-4", INK[hue])} aria-hidden /> {MEAL_TYPES[t]}</span>; })}
        </div>
        {eachDay(from, to).map((day) => {
          const planned = meals.filter((m) => m.date === day);
          return (
            <div key={day} className={cn("grid border-b last:border-b-0 md:grid-cols-[7rem_repeat(4,1fr)]", day === today && "bg-accent/40")}>
              <div className="flex items-center gap-2 px-4 py-2 md:block md:px-5 md:py-3">
                <p className="flex-1">
                  <span className="font-medium">{weekdayName(day)}</span> <span className="text-[0.82rem] text-muted-foreground md:block">{formatDayMonth(day)}</span>
                  {day === today && <span className="ml-2 text-[0.8rem] font-medium text-primary md:ml-0 md:block">Today</span>}
                  {planned.length === 0 && <span className="block text-[0.82rem] text-muted-foreground md:hidden">Nothing planned</span>}
                </p>
                <PlanDayDialog date={day} types={TYPES} meals={planned} ideas={ideas} trigger={<Button size="sm" variant={planned.length ? "ghost" : "outline"} className="md:-ml-2.5 md:text-primary" aria-label={`Plan ${formatDate(day)}`}>{planned.length ? "Change" : "Plan"}</Button>} />
              </div>
              <div className={cn("grid grid-cols-2 gap-2 px-4 pb-3 md:contents", planned.length === 0 && "hidden")}>
                {TYPES.map((type) => {
                  const meal = find(day, type);
                  return (
                    <div key={type} className={cn("min-w-0 md:border-l md:p-1.5", !meal && "hidden md:block")}>
                      {meal ? (
                        <MealDetails
                          meal={meal}
                          items={items}
                          known={known}
                          trigger={
                            <button type="button" className={cn("h-full min-h-14 w-full rounded-lg px-3 py-2 text-left outline-none hover:brightness-97 focus-visible:ring-3 focus-visible:ring-ring/50", TINT[categoryStyle(type).hue])}>
                              <span className="block text-[0.74rem] font-medium md:hidden">{MEAL_TYPES[type]}</span>
                              <span className="line-clamp-2 text-sm font-medium text-foreground">{meal.dishes.map((d) => d.name).join(", ")}</span>
                              {meal.cooked && <Pill tone="good" className="mt-1 bg-card">Cooked</Pill>}
                            </button>
                          }
                        />
                      ) : (
                        <PlanDayDialog
                          date={day}
                          types={[type]}
                          meals={planned}
                          ideas={ideas}
                          trigger={
                            <button type="button" aria-label={`Plan ${MEAL_TYPES[type].toLowerCase()} for ${formatDate(day)}`} className="flex h-full min-h-14 w-full items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                              <Plus className="size-3.5" aria-hidden />
                            </button>
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </Panel>

      {needs.length > 0 && (
        <Panel
          title="Ingredients needed"
          description={missing.length ? `${missing.length} ${missing.length === 1 ? "item is" : "items are"} short for the uncooked meals this week` : "You have enough for every uncooked meal this week"}
          flush
          action={missing.length > 0 && <ActionButton size="sm" action={addMissingToList} input={{ from: needFrom, to }} successMessage="Missing ingredients are on your shopping list"><ListPlus /> Add missing to list</ActionButton>}
        >
          <ul className="divide-y">
            {needs.map((n) => (
              <li key={n.itemId} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <Link href={`/inventory/${n.itemId}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{n.name}</Link>
                <span className="text-right text-[0.82rem] text-muted-foreground tabular-nums">needs {formatQty(n.requiredMilli, n.unit)}, have {formatQty(n.stockMilli, n.unit)}</span>
                {n.missingMilli > 0 ? <Pill tone="warn">Short {formatQty(n.missingMilli, n.unit)}</Pill> : <Pill tone="good">Enough</Pill>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
