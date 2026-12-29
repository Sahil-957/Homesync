import { MEAL_TYPES, VISITS } from "@/lib/constants";
import { formatDate, weekdayName } from "@/lib/dates";
import type { Visit } from "@/lib/attendance";

type Meal = { mealType: keyof typeof MEAL_TYPES; specialInstructions: string | null; dishes: { name: string; instructions: string | null }[] };

export function mealLine(meal: Meal): string {
  const dishes = meal.dishes.map((d) => (d.instructions ? `${d.name} (${d.instructions})` : d.name)).join(", ");
  return `${MEAL_TYPES[meal.mealType]}: ${dishes}${meal.specialInstructions ? `. Note: ${meal.specialInstructions}` : ""}`;
}

/** The message for the maid about one visit, ready to send. */
export function visitMessage({ name, date, visit, meals, jobs }: { name: string; date: string; visit: Visit | null; meals: Meal[]; jobs: string[] }): string {
  const parts = [`Hello ${name}, for ${weekdayName(date)} ${formatDate(date)}${visit ? ` ${VISITS[visit].toLowerCase()}` : ""}:`];
  if (meals.length) parts.push(["To cook", ...meals.map((m) => `• ${mealLine(m)}`)].join("\n"));
  if (jobs.length) parts.push([meals.length ? "Also" : "Jobs", ...jobs.map((j) => `• ${j}`)].join("\n"));
  return parts.join("\n\n");
}
