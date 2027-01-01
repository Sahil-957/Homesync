import Link from "next/link";
import { MessageCircle, Moon, Pencil, Plus, ShoppingBasket, Sun } from "lucide-react";
import { cn } from "cn";
import { TINT } from "@/components/app/hues";
import { Pill } from "@/components/app/primitives";
import { Button } from "@/components/ui/button";
import { VISIT_KEYS, VISIT_MEALS, type DayMarks, type Visit } from "@/lib/attendance";
import { MEAL_TYPES, VISITS } from "@/lib/constants";
import { whatsAppHref } from "@/lib/phone";
import { visitMessage } from "@/lib/visit-message";
import type { MealDTO } from "@/server/services/meals";
import type { DutyDTO, StaffDTO } from "@/server/services/staff";
import { PlanDayDialog, type DishIdeas } from "../meals/plan-day";
import { VisitAttendance } from "./attendance-buttons";
import { DutyTick, MealTick } from "./visit-ticks";

type Props = { staff: StaffDTO; date: string; today: string; marks: DayMarks; meals: MealDTO[]; ideas: DishIdeas; duties: DutyDTO[]; canMark: boolean };

/** One card for each visit: did they come, what to cook, what else to do, and the list to send them. */
export function VisitPlan(props: Props) {
  const visits: (Visit | null)[] = props.staff.visitsPerDay === 1 ? [null] : VISIT_KEYS;
  return <div className={cn("grid items-start gap-5", visits.length > 1 && "md:grid-cols-2")}>{visits.map((visit) => <VisitCard key={visit ?? "day"} {...props} visit={visit} />)}</div>;
}

function VisitCard({ staff, date, today, marks, meals, ideas, duties, canMark, visit }: Props & { visit: Visit | null }) {
  const covered = visit ? [visit] : VISIT_KEYS;
  const types = covered.flatMap((v) => VISIT_MEALS[v]);
  const toCook = staff.cooks ? types.flatMap((type) => meals.filter((m) => m.mealType === type)) : [];
  // Someone who comes once has one list, so a job for either visit belongs on it.
  const jobs = duties.flatMap((d) => {
    const on = d.visits.find((v) => covered.includes(v));
    return d.onToday && on ? [{ ...d, on }] : [];
  });
  const ahead = date > today;
  const Icon = visit === "EVENING" ? Moon : Sun;
  const plan = <PlanDayDialog date={date} types={types} meals={meals} ideas={ideas} trigger={toCook.length ? <Button size="sm" variant="ghost"><Pencil /> Change</Button> : <Button size="sm" variant="outline"><Plus /> Choose dishes</Button>} />;
  return (
    <section className="rounded-xl border bg-card p-4 shadow-card sm:p-5" aria-label={visit ? `${VISITS[visit]} visit` : "Visit"}>
      <div className="flex items-center gap-3">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", TINT[visit === "EVENING" ? "violet" : "orange"])}><Icon className="size-4.5" aria-hidden /></span>
        <h2 className="flex-1 font-semibold">{visit ? VISITS[visit] : ahead ? "Tomorrow’s visit" : "Today’s visit"}</h2>
        {(toCook.length > 0 || jobs.length > 0) && (
          <Button asChild size="sm" variant="outline">
            <a href={whatsAppHref(staff.phone, visitMessage({ name: staff.name, date, visit, meals: toCook, jobs: jobs.map((j) => j.title) }))} target="_blank" rel="noreferrer" aria-label={`Send the ${visit ? VISITS[visit].toLowerCase() : "day’s"} list on WhatsApp`}><MessageCircle className="text-ink-green" /> Send list</a>
          </Button>
        )}
      </div>

      {canMark && !ahead && <div className="mt-4"><VisitAttendance staffId={staff.id} date={date} marks={marks} visit={visit} /></div>}

      {staff.cooks && (
        <div className="mt-4">
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h3 className="text-[0.82rem] font-medium text-muted-foreground">To cook</h3>
            {plan}
          </div>
          {toCook.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">Nothing chosen for {types.map((t) => MEAL_TYPES[t].toLowerCase()).join(types.length > 2 ? ", " : " or ")} yet.</p>
          ) : (
            <div className="-mx-2 mt-1">
              {toCook.map((meal) =>
                ahead ? (
                  <p key={meal.id} className="px-2 py-1.5"><span className="block text-[0.78rem] text-muted-foreground">{MEAL_TYPES[meal.mealType]}</span><span className="block text-sm font-medium">{meal.dishes.map((d) => d.name).join(", ")}</span></p>
                ) : (
                  <MealTick key={meal.id} meal={meal} label={MEAL_TYPES[meal.mealType]} />
                ),
              )}
              <Link href="/kitchen?open=add" className="inline-flex items-center gap-1.5 px-2 py-1.5 text-[0.82rem] font-medium text-primary hover:underline"><ShoppingBasket className="size-4" aria-hidden /> What to buy for this</Link>
            </div>
          )}
        </div>
      )}

      {jobs.length > 0 && (
        <div className="mt-4">
          <h3 className="flex items-center justify-between text-[0.82rem] font-medium text-muted-foreground">
            Other jobs
            {!ahead && <Pill tone={jobs.every((j) => j.done.includes(j.on)) ? "good" : "neutral"}>{jobs.filter((j) => j.done.includes(j.on)).length} of {jobs.length} done</Pill>}
          </h3>
          <div className="-mx-2 mt-1">
            {jobs.map((job) => (ahead ? <p key={job.id} className="px-2 py-1.5 text-sm">{job.title}</p> : <DutyTick key={job.id} dutyId={job.id} date={date} visit={job.on} done={job.done.includes(job.on)} title={job.title} />))}
          </div>
        </div>
      )}
    </section>
  );
}
