import { convertMilli, type UnitCode } from "@/lib/units";

export type IngredientNeed = { itemId: string; quantityMilli: number; unit: UnitCode };
export type StockLevel = { itemId: string; name: string; unit: UnitCode; stockMilli: number };
export type Requirement = StockLevel & { requiredMilli: number; missingMilli: number };

/** Adds up what planned meals need, in each item's own unit, and compares it with stock. */
export function computeRequirements(needs: IngredientNeed[], stock: StockLevel[]): Requirement[] {
  const levels = new Map(stock.map((s) => [s.itemId, s]));
  const required = new Map<string, number>();
  for (const need of needs) {
    const level = levels.get(need.itemId);
    if (!level) continue;
    const milli = convertMilli(need.quantityMilli, need.unit, level.unit);
    required.set(need.itemId, (required.get(need.itemId) ?? 0) + milli);
  }
  return [...required.entries()]
    .map(([itemId, requiredMilli]) => {
      const level = levels.get(itemId)!;
      return {
        ...level,
        requiredMilli,
        missingMilli: Math.max(0, requiredMilli - Math.max(0, level.stockMilli)),
      };
    })
    .sort((a, b) => b.missingMilli - a.missingMilli || a.name.localeCompare(b.name));
}
