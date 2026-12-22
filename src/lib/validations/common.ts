import { z } from "zod";

/**
 * Field building blocks shared by every module's schema.
 *
 * Form values stay strings end to end — amounts, quantities and dates — so the
 * same schema validates the React Hook Form on the client and the server
 * action input without transforms. The server converts with `parseDate`,
 * `D()` (src/lib/money.ts) and `nullable` at the edge of the service layer.
 */

const DECIMAL = /^-?\d{1,14}(\.\d{1,6})?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const clean = (v: string) => v.replace(/,/g, "").trim();

/** A required, non-negative amount. */
export const money = (label = "Amount") =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .refine((v) => DECIMAL.test(clean(v)), `${label} must be a number.`)
    .refine((v) => !clean(v).startsWith("-"), `${label} cannot be negative.`);

/** A required amount that must be greater than zero. */
export const positiveMoney = (label = "Amount") =>
  money(label).refine((v) => /[1-9]/.test(clean(v)), `${label} must be more than zero.`);

/** An amount that may be blank (treated as zero or null by the server). */
export const optionalMoney = (label = "Amount") =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || DECIMAL.test(clean(v)), `${label} must be a number.`)
    .refine((v) => !clean(v).startsWith("-"), `${label} cannot be negative.`);

/** An amount that may be negative (opening balances, adjustments). */
export const signedMoney = (label = "Amount") =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .refine((v) => DECIMAL.test(clean(v)), `${label} must be a number.`);

export const quantity = (label = "Quantity") => positiveMoney(label);
export const optionalQuantity = (label = "Quantity") => optionalMoney(label);

export const percent = (label = "Percentage") =>
  money(label).refine((v) => Number(clean(v)) <= 100, `${label} cannot exceed 100.`);

export const isoDate = (label = "Date") =>
  z.string().trim().min(1, `${label} is required.`).refine(isValidIsoDate, `${label} is not a valid date.`);

export const optionalIsoDate = (label = "Date") =>
  z.string().trim().refine((v) => v === "" || isValidIsoDate(v), `${label} is not a valid date.`);

export const requiredId = (label = "This field") => z.string().trim().min(1, `${label} is required.`);
export const optionalId = () => z.string().trim();

export const requiredText = (label: string, max = 200) =>
  z.string().trim().min(1, `${label} is required.`).max(max, `${label} is too long.`);

export const optionalText = (label: string, max = 2000) =>
  z.string().trim().max(max, `${label} is too long.`);

export const optionalEmail = () =>
  z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address.");

// ---------------------------------------------------------------------------
// Server-side converters
// ---------------------------------------------------------------------------

/** "2026-12-31" → UTC midnight, the form every `@db.Date` column stores. */
export function parseDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function parseOptionalDate(value: string | null | undefined): Date | null {
  return value ? parseDate(value) : null;
}

/** Empty string → null, for optional foreign keys and text. */
export function nullable(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

/** Strip thousands separators so the value is safe for Prisma.Decimal. */
export function decimalString(value: string | null | undefined, fallback = "0"): string {
  const v = value ? clean(value) : "";
  return v === "" ? fallback : v;
}

/** Date → "yyyy-mm-dd" for form defaults. */
export function toIsoDate(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : "";
}
