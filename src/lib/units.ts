import { Decimal } from "decimal.js";

export type UnitCode = "KG" | "G" | "L" | "ML" | "PCS" | "DOZEN" | "PACK" | "BOTTLE" | "BOX" | "ROLL";

/** Quantities are handled as whole thousandths, so 0.1 + 0.2 kg is exactly 0.3 kg. */
type DecimalLike = { toString(): string } | string | number;

export function toMilli(value: DecimalLike | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return new Decimal(value.toString()).times(1000).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function fromMilli(milli: number): string {
  return new Decimal(milli).dividedBy(1000).toFixed(3);
}

export function milliToInput(milli: number | null | undefined): string {
  if (milli === null || milli === undefined) return "";
  return new Decimal(milli).dividedBy(1000).toString();
}

const UNITS: Record<UnitCode, { label: string; family: string; factor: number }> = {
  KG: { label: "kg", family: "mass", factor: 1000 },
  G: { label: "g", family: "mass", factor: 1 },
  L: { label: "L", family: "volume", factor: 1000 },
  ML: { label: "ml", family: "volume", factor: 1 },
  PCS: { label: "pcs", family: "count", factor: 1 },
  DOZEN: { label: "dozen", family: "count", factor: 12 },
  PACK: { label: "pack", family: "pack", factor: 1 },
  BOTTLE: { label: "bottle", family: "bottle", factor: 1 },
  BOX: { label: "box", family: "box", factor: 1 },
  ROLL: { label: "roll", family: "roll", factor: 1 },
};

export const UNIT_CODES = Object.keys(UNITS) as UnitCode[];
export const unitLabel = (unit: UnitCode) => UNITS[unit].label;

export function compatibleUnits(unit: UnitCode): UnitCode[] {
  return UNIT_CODES.filter((code) => UNITS[code].family === UNITS[unit].family);
}

export function canConvert(from: UnitCode, to: UnitCode): boolean {
  return UNITS[from].family === UNITS[to].family;
}

/** Converts a quantity in thousandths between compatible units. */
export function convertMilli(milli: number, from: UnitCode, to: UnitCode): number {
  if (from === to) return milli;
  if (!canConvert(from, to)) throw new Error(`Cannot convert ${UNITS[from].label} to ${UNITS[to].label}`);
  return new Decimal(milli)
    .times(UNITS[from].factor)
    .dividedBy(UNITS[to].factor)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toNumber();
}

export function formatQty(milli: number, unit: UnitCode): string {
  const value = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(milli / 1000);
  return `${value} ${UNITS[unit].label}`;
}

/** Electricity units, kept in hundredths: 14250 is "142.5". */
export const formatUnits = (hundredths: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(hundredths / 100);

/** A delivered quantity with its everyday name: "1 litre", "2 cans". */
export function formatDelivered(milli: number, name: string): string {
  const value = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(milli / 1000);
  return `${value} ${name}${milli > 1000 && /[a-z]$/.test(name) && !/s$/.test(name) ? "s" : ""}`;
}
