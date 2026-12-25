export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const pick = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value)?.slice(0, 200) || undefined;

/** Ignores anything that is not a UUID, so a mistyped address cannot cause a database error. */
export const uuidParam = (value: string | string[] | undefined): string | undefined => {
  const text = pick(value);
  return text && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text) ? text : undefined;
};

export const oneOf = <T extends string>(value: string | string[] | undefined, allowed: readonly T[], fallback: T): T =>
  allowed.find((option) => option === pick(value)) ?? fallback;
