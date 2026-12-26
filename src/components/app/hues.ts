export type Hue = "blue" | "green" | "violet" | "orange" | "pink" | "cyan" | "slate";

/** Soft background with a readable icon or text colour on it. */
export const TINT: Record<Hue, string> = {
  blue: "bg-tint-blue text-ink-blue",
  green: "bg-tint-green text-ink-green",
  violet: "bg-tint-violet text-ink-violet",
  orange: "bg-tint-orange text-ink-orange",
  pink: "bg-tint-pink text-ink-pink",
  cyan: "bg-tint-cyan text-ink-cyan",
  slate: "bg-tint-slate text-ink-slate",
};
export const INK: Record<Hue, string> = {
  blue: "text-ink-blue",
  green: "text-ink-green",
  violet: "text-ink-violet",
  orange: "text-ink-orange",
  pink: "text-ink-pink",
  cyan: "text-ink-cyan",
  slate: "text-ink-slate",
};
/** Solid colour for bars and dots. */
export const FILL: Record<Hue, string> = {
  blue: "bg-fill-blue",
  green: "bg-fill-green",
  violet: "bg-fill-violet",
  orange: "bg-fill-orange",
  pink: "bg-fill-pink",
  cyan: "bg-fill-cyan",
  slate: "bg-fill-slate",
};

/** The same order as the chart series, so a person has one colour everywhere. */
const PEOPLE: Hue[] = ["blue", "green", "orange", "violet"];
export function personHue(members: { id: string }[], id: string | undefined): Hue {
  const index = members.findIndex((m) => m.id === id);
  return index < 0 ? "slate" : PEOPLE[index % PEOPLE.length];
}

const NAMED: Hue[] = ["violet", "orange", "cyan", "pink", "green", "blue"];
/** A steady colour for something known only by name, such as a store. */
export const nameHue = (name: string): Hue => NAMED[[...name.trim().toLowerCase()].reduce((hash, c) => (hash * 33 + c.charCodeAt(0)) % 9973, 7) % NAMED.length];
