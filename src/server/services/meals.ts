import "server-only";
import { z } from "zod";
import { MEAL_TYPES } from "@/lib/constants";
import { COMMON_DISHES } from "@/lib/dishes";
import { addDays, formatDate, startOfWeek, toDbDate, todayISO, toISO } from "@/lib/dates";
import { canConvert, convertMilli, fromMilli, toMilli, unitLabel, type UnitCode } from "@/lib/units";
import { zBool, zDate, zEnum, zId, zJson, zOptText, zQty, zQtyOrZero, zText, zUnit } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { computeRequirements, type Requirement } from "@/server/domain/meals";
import { DomainError, isUniqueViolation, notFound } from "@/server/errors";
import { postMovements } from "@/server/services/ledger";

const ingredientSchema = z.object({ itemId: zId, quantity: zQty, unit: zUnit });

export const mealSchema = z.object({
  date: zDate,
  mealType: zEnum(MEAL_TYPES),
  specialInstructions: zOptText(),
  dishes: zJson(
    z
      .array(z.object({ name: zText("a dish name", 80), instructions: zOptText(), ingredients: z.array(ingredientSchema).max(40) }))
      .min(1, "Add at least one dish.")
      .max(12),
  ),
});
export type MealInput = z.output<typeof mealSchema>;

/** Checks that items are ours and that every unit can be converted to the item's own unit. */
async function loadItems(tx: Tx, ctx: Ctx, needs: { itemId: string; unit: UnitCode }[]) {
  const ids = [...new Set(needs.map((n) => n.itemId))];
  const items = await tx.inventoryItem.findMany({
    where: { householdId: ctx.householdId, id: { in: ids } },
    select: { id: true, name: true, unit: true },
  });
  const byId = new Map(items.map((i) => [i.id, { ...i, unit: i.unit as UnitCode }]));
  for (const need of needs) {
    const item = byId.get(need.itemId);
    if (!item) throw notFound("An ingredient");
    if (!canConvert(need.unit, item.unit)) {
      throw new DomainError("UNIT_MISMATCH", `${item.name} is tracked in ${unitLabel(item.unit)}, so it cannot be measured in ${unitLabel(need.unit)}.`);
    }
  }
  return byId;
}

const dishRows = (dishes: MealInput["dishes"]) =>
  dishes.map((dish, sortOrder) => ({
    dishName: dish.name,
    instructions: dish.instructions,
    sortOrder,
    ingredients: {
      create: dish.ingredients.map((i) => ({ inventoryItemId: i.itemId, quantity: fromMilli(i.quantity), unit: i.unit })),
    },
  }));

async function writeMeal(tx: Tx, ctx: Ctx, id: string | undefined, input: MealInput): Promise<{ id: string }> {
  await loadItems(tx, ctx, input.dishes.flatMap((d) => d.ingredients));
  const data = {
    date: toDbDate(input.date),
    mealType: input.mealType,
    specialInstructions: input.specialInstructions ?? null,
    dishes: { create: dishRows(input.dishes) },
  };
  let mealId = id;
  if (mealId) {
    const meal = await tx.mealPlan.findFirst({ where: { id: mealId, householdId: ctx.householdId } });
    if (!meal) throw notFound("That meal");
    if (meal.consumedAt) throw new DomainError("CONSUMED", "This meal is already marked as cooked. Undo that before editing it.");
    await tx.mealItem.deleteMany({ where: { mealPlanId: mealId } });
    await tx.mealPlan.update({ where: { id: mealId }, data });
  } else {
    mealId = (await tx.mealPlan.create({ data: { householdId: ctx.householdId, ...data } })).id;
  }
  await audit(tx, ctx, {
    action: id ? "meal.updated" : "meal.planned",
    entityType: "MealPlan",
    entityId: mealId,
    summary: `${id ? "Updated" : "Planned"} ${MEAL_TYPES[input.mealType].toLowerCase()} for ${formatDate(input.date)}: ${input.dishes.map((d) => d.name).join(", ")}`,
  });
  return { id: mealId };
}

/** Saving a plan never touches stock. */
export async function saveMeal(ctx: Ctx, id: string | undefined, input: MealInput): Promise<{ id: string }> {
  try {
    return await transaction((tx) => writeMeal(tx, ctx, id, input));
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new DomainError("DUPLICATE", `${MEAL_TYPES[input.mealType]} is already planned for ${formatDate(input.date)}.`);
    }
    throw error;
  }
}

const zDishNames = z.array(zText("a dish name", 80)).max(12).optional();
export const dayPlanSchema = z.object({
  date: zDate,
  /** Dish names for each meal. A meal left out stays as it is, and an empty list clears it. */
  meals: zJson(z.object({ BREAKFAST: zDishNames, LUNCH: zDishNames, DINNER: zDishNames, SNACKS: zDishNames })),
});

/** Plans a day by dish name alone. A dish cooked before keeps its recipe and instructions. */
export async function planDay(ctx: Ctx, input: z.output<typeof dayPlanSchema>): Promise<void> {
  const [planned, known] = await Promise.all([listMeals(ctx, input.date, input.date), listKnownDishes(ctx)]);
  await writePlans(async (tx) => {
    for (const mealType of Object.keys(MEAL_TYPES) as (keyof typeof MEAL_TYPES)[]) {
      const wanted = input.meals[mealType];
      const names = wanted?.filter((name, i) => wanted.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i);
      const meal = planned.find((m) => m.mealType === mealType);
      if (!names || meal?.cooked || names.join("\n") === (meal?.dishes.map((d) => d.name) ?? []).join("\n")) continue;
      if (names.length === 0) {
        // Someone may have marked it as cooked a moment ago, and then its stock record must stay.
        await tx.mealPlan.deleteMany({ where: { id: meal!.id, householdId: ctx.householdId, consumedAt: null } });
        continue;
      }
      const find = (name: string) => [...(meal?.dishes ?? []), ...known].find((d) => d.name.toLowerCase() === name.toLowerCase());
      await writeMeal(tx, ctx, meal?.id, { date: input.date, mealType, specialInstructions: meal?.specialInstructions ?? undefined, dishes: names.map((name) => toDishInput(find(name) ?? { name, instructions: null, ingredients: [] })) });
    }
  });
}

/** Both people can plan the same day at once. The second is told, instead of losing either plan. */
async function writePlans(work: (tx: Tx) => Promise<void>): Promise<void> {
  try {
    await transaction(work);
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError("DUPLICATE", "Someone else just planned this. Close this and look again before you change it.");
    throw error;
  }
}

const toDishInput = (d: MealDTO["dishes"][number]): MealInput["dishes"][number] => ({
  name: d.name,
  instructions: d.instructions ?? undefined,
  ingredients: d.ingredients.map((i) => ({ itemId: i.itemId, quantity: i.quantity, unit: i.unit })),
});

/** Fills the empty meals of a week with what was planned the week before. */
export async function repeatLastWeek(ctx: Ctx, day: string, today = todayISO()): Promise<{ count: number }> {
  const weekStart = startOfWeek(day);
  const [before, planned] = await Promise.all([listMeals(ctx, addDays(weekStart, -7), addDays(weekStart, -1)), listMeals(ctx, weekStart, addDays(weekStart, 6))]);
  const taken = new Set(planned.map((m) => `${m.date} ${m.mealType}`));
  const copies = before.map((m) => ({ ...m, date: addDays(m.date, 7) })).filter((m) => m.date >= today && !taken.has(`${m.date} ${m.mealType}`));
  if (!copies.length) throw new DomainError("NOTHING_TO_COPY", before.length ? "Every day left in this week is already planned." : "Nothing was planned the week before.");
  await writePlans(async (tx) => {
    for (const m of copies) await writeMeal(tx, ctx, undefined, { date: m.date, mealType: m.mealType, specialInstructions: m.specialInstructions ?? undefined, dishes: m.dishes.map(toDishInput) });
  });
  return { count: copies.length };
}

export async function deleteMeal(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const meal = await tx.mealPlan.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!meal) throw notFound("That meal");
    if (meal.consumedAt) throw new DomainError("CONSUMED", "This meal is already marked as cooked. Undo that before deleting it.");
    await tx.mealPlan.delete({ where: { id } });
    await audit(tx, ctx, {
      action: "meal.deleted",
      entityType: "MealPlan",
      entityId: id,
      summary: `Removed ${MEAL_TYPES[meal.mealType].toLowerCase()} planned for ${formatDate(meal.date)}`,
    });
  });
}

export const copyMealSchema = z.object({ id: zId, date: zDate, mealType: zEnum(MEAL_TYPES) });

export async function copyMeal(ctx: Ctx, input: z.output<typeof copyMealSchema>): Promise<{ id: string }> {
  const source = await getMeal(ctx, input.id);
  if (!source) throw notFound("That meal");
  return saveMeal(ctx, undefined, {
    date: input.date,
    mealType: input.mealType,
    specialInstructions: source.specialInstructions ?? undefined,
    dishes: source.dishes.map(toDishInput),
  });
}

export const consumeSchema = z.object({
  id: zId,
  items: zJson(z.array(z.object({ itemId: zId, quantity: zQtyOrZero, unit: zUnit })).max(200)),
  allowNegative: zBool,
});

/** Confirms a meal was cooked and deducts what was actually used, once. */
export async function confirmMeal(ctx: Ctx, input: z.output<typeof consumeSchema>): Promise<void> {
  await transaction(async (tx) => {
    const claimed = await tx.mealPlan.updateMany({
      where: { id: input.id, householdId: ctx.householdId, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    const meal = await tx.mealPlan.findFirst({ where: { id: input.id, householdId: ctx.householdId } });
    if (!meal) throw notFound("That meal");
    if (!claimed.count) throw new DomainError("CONSUMED", "This meal is already marked as cooked.");

    const used = input.items.filter((i) => i.quantity > 0);
    const items = await loadItems(tx, ctx, used);
    const totals = new Map<string, number>();
    for (const line of used) {
      const milli = convertMilli(line.quantity, line.unit, items.get(line.itemId)!.unit);
      totals.set(line.itemId, (totals.get(line.itemId) ?? 0) + milli);
    }
    const mealName = MEAL_TYPES[meal.mealType];
    const label = `${mealName}, ${formatDate(meal.date)}`;
    await postMovements(
      tx,
      ctx,
      [...totals].map(([itemId, quantity]) => ({
        itemId,
        deltaMilli: -quantity,
        type: "MEAL_CONSUMPTION" as const,
        reason: label,
        mealPlanId: meal.id,
      })),
      { allowNegative: input.allowNegative },
    );
    await audit(tx, ctx, {
      action: "meal.cooked",
      entityType: "MealPlan",
      entityId: meal.id,
      summary: `Marked ${mealName.toLowerCase()} on ${formatDate(meal.date)} as cooked${totals.size ? ` and used ${totals.size} ${totals.size === 1 ? "ingredient" : "ingredients"}` : ""}`,
    });
  });
}

/** Puts back exactly what this meal took out. */
export async function undoMeal(ctx: Ctx, id: string): Promise<void> {
  await transaction(async (tx) => {
    const released = await tx.mealPlan.updateMany({
      where: { id, householdId: ctx.householdId, consumedAt: { not: null } },
      data: { consumedAt: null },
    });
    if (!released.count) throw new DomainError("NOT_CONSUMED", "This meal is not marked as cooked.");
    const used = await tx.inventoryMovement.groupBy({
      by: ["itemId"],
      where: { householdId: ctx.householdId, mealPlanId: id },
      _sum: { quantityDelta: true },
    });
    await postMovements(
      tx,
      ctx,
      used.map((u) => ({
        itemId: u.itemId,
        deltaMilli: -toMilli(u._sum.quantityDelta),
        type: "MEAL_CONSUMPTION" as const,
        reason: "Meal marked as not cooked",
        mealPlanId: id,
      })),
    );
    await audit(tx, ctx, { action: "meal.uncooked", entityType: "MealPlan", entityId: id, summary: "Undid a cooked meal and returned its ingredients to stock" });
  });
}

// ── Reads ──

const mealInclude = {
  dishes: {
    orderBy: { sortOrder: "asc" },
    include: { ingredients: { include: { inventoryItem: { select: { name: true, unit: true } } } } },
  },
} as const;

async function findMeals(ctx: Ctx, where: { id?: string; from?: string; to?: string }) {
  const rows = await db.mealPlan.findMany({
    where: {
      householdId: ctx.householdId,
      id: where.id,
      ...(where.from && where.to && { date: { gte: toDbDate(where.from), lte: toDbDate(where.to) } }),
    },
    include: mealInclude,
    orderBy: [{ date: "asc" }, { mealType: "asc" }],
  });
  return rows.map((m) => ({
    id: m.id,
    date: toISO(m.date),
    mealType: m.mealType,
    specialInstructions: m.specialInstructions,
    cooked: Boolean(m.consumedAt),
    dishes: m.dishes.map((d) => ({
      name: d.dishName,
      instructions: d.instructions,
      ingredients: d.ingredients.map((i) => ({
        itemId: i.inventoryItemId,
        name: i.inventoryItem.name,
        itemUnit: i.inventoryItem.unit as UnitCode,
        quantity: toMilli(i.quantity),
        unit: i.unit as UnitCode,
      })),
    })),
  }));
}
export type MealDTO = Awaited<ReturnType<typeof findMeals>>[number];

export const listMeals = (ctx: Ctx, from: string, to: string) => findMeals(ctx, { from, to });
export const getMeal = async (ctx: Ctx, id: string) => (await findMeals(ctx, { id }))[0] ?? null;

/** What the uncooked meals in this range need, compared with current stock. */
export async function getRequirements(ctx: Ctx, from: string, to: string): Promise<Requirement[]> {
  const meals = (await listMeals(ctx, from, to)).filter((m) => !m.cooked);
  const needs = meals.flatMap((m) =>
    m.dishes.flatMap((d) => d.ingredients.map((i) => ({ itemId: i.itemId, quantityMilli: i.quantity, unit: i.unit }))),
  );
  const items = await db.inventoryItem.findMany({
    where: { householdId: ctx.householdId, id: { in: [...new Set(needs.map((n) => n.itemId))] } },
    include: { stock: true },
  });
  return computeRequirements(
    needs,
    items.map((i) => ({ itemId: i.id, name: i.name, unit: i.unit as UnitCode, stockMilli: toMilli(i.stock?.quantity) })),
  );
}

/** Dishes planned before, newest first, so they can be reused with their ingredients. */
export async function listKnownDishes(ctx: Ctx) {
  const rows = await db.mealItem.findMany({
    where: { mealPlan: { householdId: ctx.householdId } },
    include: { ingredients: { include: { inventoryItem: { select: { name: true, unit: true } } } } },
    orderBy: { mealPlan: { date: "desc" } },
    take: 200,
  });
  const seen = new Map<string, MealDTO["dishes"][number]>();
  for (const d of rows) {
    const key = d.dishName.toLowerCase();
    if (seen.has(key)) continue;
    seen.set(key, {
      name: d.dishName,
      instructions: d.instructions,
      ingredients: d.ingredients.map((i) => ({
        itemId: i.inventoryItemId,
        name: i.inventoryItem.name,
        itemUnit: i.inventoryItem.unit as UnitCode,
        quantity: toMilli(i.quantity),
        unit: i.unit as UnitCode,
      })),
    });
  }
  return [...seen.values()];
}

type MealType = keyof typeof MEAL_TYPES;

/** Names to pick from for each meal: what this household cooks most, then common dishes. */
export async function listDishIdeas(ctx: Ctx): Promise<Record<MealType, string[]>> {
  const rows = await db.mealItem.findMany({
    where: { mealPlan: { householdId: ctx.householdId } },
    select: { dishName: true, mealPlan: { select: { mealType: true } } },
    orderBy: { mealPlan: { date: "desc" } },
    take: 300,
  });
  const ideas = {} as Record<MealType, string[]>;
  for (const type of Object.keys(MEAL_TYPES) as MealType[]) {
    const counts = new Map<string, number>();
    for (const r of rows) if (r.mealPlan.mealType === type) counts.set(r.dishName, (counts.get(r.dishName) ?? 0) + 1);
    const own = [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const seen = new Set<string>();
    ideas[type] = [...own, ...COMMON_DISHES[type]].filter((name) => !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase())).slice(0, 16);
  }
  return ideas;
}
