import { z } from "zod";
import { isISODate, isMonth } from "@/lib/dates";
import { toPaise } from "@/lib/money";
import { toMilli, UNIT_CODES, type UnitCode } from "@/lib/units";

/** Shared building blocks. Money comes out as paise and quantities as thousandths. */
export const zId = z.uuid("Choose an option.");
export const zOptId = zId.optional();

const clean = (value: string | number) => String(value).replace(/[₹,\s]/g, "");
const numeric = z.union([z.string(), z.number()], { error: "Enter a number." }).transform(clean);

export const zMoney = numeric
  .refine((v) => /^\d{1,9}(\.\d{1,2})?$/.test(v), "Enter an amount like 1250 or 1250.50.")
  .transform((v) => toPaise(v));
export const zAmount = zMoney.refine((v) => v > 0, "Enter an amount greater than zero.");
export const zSignedMoney = numeric
  .refine((v) => /^-?\d{1,9}(\.\d{1,2})?$/.test(v), "Enter an amount like 500 or -500.")
  .transform((v) => toPaise(v));

export const zQtyOrZero = numeric
  .refine((v) => /^\d{1,8}(\.\d{1,3})?$/.test(v), "Enter a quantity like 2 or 0.5.")
  .transform((v) => toMilli(v));
export const zQty = zQtyOrZero.refine((v) => v > 0, "Enter a quantity greater than zero.");
export const zUnit = z.enum(UNIT_CODES as [UnitCode, ...UnitCode[]], { error: "Choose a unit." });

export const zDate = z.string({ error: "Choose a date." }).refine(isISODate, "Choose a valid date.");
export const zMonth = z.string().refine(isMonth, "Choose a valid month.");

export const zText = (label: string, max = 120) =>
  z
    .string({ error: `Enter ${label}.` })
    .trim()
    .min(1, `Enter ${label}.`)
    .max(max, `Keep this under ${max} characters.`);
export const zOptText = (max = 1000) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .transform((v) => v || undefined)
    .optional();

export const zInt = (min: number, max: number) =>
  z.coerce
    .number({ error: "Enter a whole number." })
    .int("Enter a whole number.")
    .min(min, `Enter ${min} or more.`)
    .max(max, `Enter ${max} or less.`);

/** Checkboxes and switches: absent means false. */
export const zBool = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === "on" || v === "true");

export const zEnum = <T extends Record<string, string>>(labels: T) =>
  z.enum(Object.keys(labels) as [Extract<keyof T, string>, ...Extract<keyof T, string>[]], {
    error: "Choose an option.",
  });

/** Structured values that a form submits as one JSON field. */
export const zJson = <S extends z.ZodType>(schema: S) =>
  z.preprocess((value, ctx) => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "This part of the form could not be read." });
      return z.NEVER;
    }
  }, schema);

export const zIdempotencyKey = z.uuid().optional();
