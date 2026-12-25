import { Decimal } from "decimal.js";

/**
 * All money arithmetic runs on whole paise (integers). Decimal columns are
 * converted at the database boundary with `toPaise` and `fromPaise`.
 */
type DecimalLike = { toString(): string } | string | number;

export function toPaise(value: DecimalLike | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return new Decimal(value.toString()).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** Exact decimal string for a Decimal(12,2) column or a form input. */
export function fromPaise(paise: number): string {
  return new Decimal(paise).dividedBy(100).toFixed(2);
}

/** Form-friendly value: "1200" rather than "1200.00". */
export function paiseToInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  return new Decimal(paise).dividedBy(100).toString();
}

const whole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

/** ₹1,24,500 or ₹99.50. Paise appear only when there are some. */
export function formatPaise(paise: number): string {
  const rupees = paise / 100;
  return paise % 100 === 0 ? whole.format(rupees) : exact.format(rupees);
}

/** Axis labels: ₹12.5k, ₹1.2L. */
export function formatPaiseCompact(paise: number): string {
  const rupees = paise / 100;
  const abs = Math.abs(rupees);
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, "");
  if (abs >= 1e7) return `₹${trim(rupees / 1e7)}Cr`;
  if (abs >= 1e5) return `₹${trim(rupees / 1e5)}L`;
  if (abs >= 1e3) return `₹${trim(rupees / 1e3)}k`;
  return `₹${Math.round(rupees)}`;
}

/** Splits an integer total in proportion to weights. Always sums exactly to the total. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) throw new Error("allocate: weights must add up to more than zero");
  const exactShares = weights.map((w) => new Decimal(total).times(w).dividedBy(sum));
  const floors = exactShares.map((s) => s.floor().toNumber());
  let remainder = total - floors.reduce((a, b) => a + b, 0);
  const order = exactShares
    .map((share, index) => ({ index, fraction: share.minus(share.floor()).toNumber() }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (remainder <= 0) break;
    floors[index] += 1;
    remainder -= 1;
  }
  return floors;
}
