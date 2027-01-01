import { isMonth, monthOf } from "@/lib/dates";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const pick = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value)?.slice(0, 200) || undefined;

/** Ignores anything that is not a UUID, so a mistyped address cannot cause a database error. */
export const uuidParam = (value: string | string[] | undefined): string | undefined => {
  const text = pick(value);
  return text && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text) ? text : undefined;
};

/** A month up to the current one. Anything else shows the current month. */
export const pastMonth = (value: string | string[] | undefined, today: string): string => {
  const month = pick(value) ?? "";
  return isMonth(month) && month >= "2000-01" && month < monthOf(today) ? month : monthOf(today);
};

export const oneOf = <T extends string>(value: string | string[] | undefined, allowed: readonly T[], fallback: T): T =>
  allowed.find((option) => option === pick(value)) ?? fallback;
