import Decimal from "decimal.js";

/**
 * Money and quantity arithmetic.
 *
 * Non-negotiable #1: monetary values are never JavaScript numbers. Everything
 * that touches an amount goes through this module. Prisma returns its own
 * Decimal type, which is accepted here structurally via `toString()`.
 */

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -18,
  toExpPos: 30,
});

/** Anything that can be read as an exact decimal: Prisma.Decimal, string, number. */
export type Numericish = Decimal | string | number | { toString(): string };

export const MONEY_DP = 2;
export const LEDGER_DP = 4;
export const QTY_DP = 4;
export const COST_DP = 6;

/** Coerce to Decimal. Numbers are routed through their string form so a float
 *  literal can never smuggle in binary rounding error. */
export function D(value: Numericish | null | undefined): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  if (value instanceof Decimal) return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`Not a finite amount: ${value}`);
    return new Decimal(value.toString());
  }
  const s = typeof value === "string" ? value : value.toString();
  const cleaned = s.replace(/,/g, "").trim();
  if (cleaned === "" || cleaned === "-") return new Decimal(0);
  const d = new Decimal(cleaned);
  if (!d.isFinite()) throw new TypeError(`Not a finite amount: ${s}`);
  return d;
}

export const add = (a: Numericish, b: Numericish): Decimal => D(a).plus(D(b));
export const sub = (a: Numericish, b: Numericish): Decimal => D(a).minus(D(b));
export const mul = (a: Numericish, b: Numericish): Decimal => D(a).times(D(b));

export function div(a: Numericish, b: Numericish): Decimal {
  const divisor = D(b);
  if (divisor.isZero()) throw new RangeError("Division by zero");
  return D(a).dividedBy(divisor);
}

export const neg = (a: Numericish): Decimal => D(a).negated();
export const abs = (a: Numericish): Decimal => D(a).abs();

export function sum(values: Iterable<Numericish>): Decimal {
  let total = new Decimal(0);
  for (const v of values) total = total.plus(D(v));
  return total;
}

/** Round half-up to `dp` places. */
export const round = (value: Numericish, dp: number = MONEY_DP): Decimal =>
  D(value).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);

/** Round to the 4dp the ledger stores. */
export const toLedger = (value: Numericish): Decimal => round(value, LEDGER_DP);
/** Round to 2dp for display and document totals. */
export const toMoney = (value: Numericish): Decimal => round(value, MONEY_DP);
export const toQty = (value: Numericish): Decimal => round(value, QTY_DP);
export const toCost = (value: Numericish): Decimal => round(value, COST_DP);

export const isZero = (a: Numericish): boolean => D(a).isZero();
export const isNegative = (a: Numericish): boolean => D(a).isNegative() && !D(a).isZero();
export const isPositive = (a: Numericish): boolean => D(a).greaterThan(0);
export const eq = (a: Numericish, b: Numericish): boolean => D(a).equals(D(b));
export const gt = (a: Numericish, b: Numericish): boolean => D(a).greaterThan(D(b));
export const gte = (a: Numericish, b: Numericish): boolean => D(a).greaterThanOrEqualTo(D(b));
export const lt = (a: Numericish, b: Numericish): boolean => D(a).lessThan(D(b));
export const lte = (a: Numericish, b: Numericish): boolean => D(a).lessThanOrEqualTo(D(b));

export const max = (a: Numericish, b: Numericish): Decimal => (gt(a, b) ? D(a) : D(b));
export const min = (a: Numericish, b: Numericish): Decimal => (lt(a, b) ? D(a) : D(b));

/** Clamp to zero — used where a balance must never be shown negative. */
export const atLeastZero = (a: Numericish): Decimal => max(a, 0);

/** Percentage of a base: `percentOf(1000, 18)` → 180. */
export const percentOf = (base: Numericish, percent: Numericish): Decimal =>
  D(base).times(D(percent)).dividedBy(100);

/** String form safe to hand to Prisma for a Decimal column. */
export const toDbString = (value: Numericish, dp: number = LEDGER_DP): string =>
  round(value, dp).toFixed(dp);

export const toNumber = (value: Numericish): number => D(value).toNumber();

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const CURRENCY_SYMBOLS: Record<string, string> = {
  PKR: "Rs",
  USD: "$",
  EUR: "€",
  GBP: "£",
  AED: "AED",
  SAR: "SAR",
  INR: "₹",
};

export function currencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency.toUpperCase()] ?? currency.toUpperCase();
}

export interface FormatMoneyOptions {
  currency?: string;
  decimalPlaces?: number;
  withSymbol?: boolean;
  /** Render negatives as (1,234.56). */
  parenthesiseNegative?: boolean;
}

export function formatMoney(
  value: Numericish | null | undefined,
  options: FormatMoneyOptions = {},
): string {
  const {
    currency = "PKR",
    decimalPlaces = MONEY_DP,
    withSymbol = true,
    parenthesiseNegative = false,
  } = options;

  const d = round(value ?? 0, decimalPlaces);
  const negative = d.isNegative() && !d.isZero();
  const [intPart = "0", fracPart] = d.abs().toFixed(decimalPlaces).split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = fracPart ? `${grouped}.${fracPart}` : grouped;
  const withCurrency = withSymbol ? `${currencySymbol(currency)} ${body}` : body;

  if (!negative) return withCurrency;
  return parenthesiseNegative ? `(${withCurrency})` : `-${withCurrency}`;
}

export function formatQuantity(value: Numericish | null | undefined, dp = 2): string {
  const d = round(value ?? 0, dp);
  // Trim trailing zeros but keep at least one decimal place off whole numbers.
  const fixed = d.toFixed(dp);
  const trimmed = fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
  const [intPart = "0", fracPart] = trimmed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fracPart ? `${grouped}.${fracPart}` : grouped;
}

// ---------------------------------------------------------------------------
// Amount in words — required on every document PDF
// ---------------------------------------------------------------------------

const ONES = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];
const TENS = [
  "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
];

function underThousand(n: number): string {
  if (n === 0) return "";
  if (n < 20) return ONES[n] ?? "";
  if (n < 100) {
    const tens = TENS[Math.floor(n / 10)] ?? "";
    const rest = n % 10;
    return rest ? `${tens} ${ONES[rest]}` : tens;
  }
  const hundreds = `${ONES[Math.floor(n / 100)]} Hundred`;
  const rest = n % 100;
  return rest ? `${hundreds} ${underThousand(rest)}` : hundreds;
}

/** Western scale: thousand / million / billion / trillion. */
function wordsInternational(n: bigint): string {
  if (n === 0n) return "Zero";
  const groups: Array<{ value: bigint; name: string }> = [
    { value: 1_000_000_000_000n, name: "Trillion" },
    { value: 1_000_000_000n, name: "Billion" },
    { value: 1_000_000n, name: "Million" },
    { value: 1_000n, name: "Thousand" },
  ];
  const parts: string[] = [];
  let remaining = n;
  for (const { value, name } of groups) {
    if (remaining >= value) {
      const count = remaining / value;
      remaining %= value;
      parts.push(`${wordsInternational(count)} ${name}`);
    }
  }
  if (remaining > 0n) parts.push(underThousand(Number(remaining)));
  return parts.join(" ").trim();
}

/** South-Asian scale: thousand / lakh / crore / arab — used for PKR and INR. */
function wordsSouthAsian(n: bigint): string {
  if (n === 0n) return "Zero";
  const groups: Array<{ value: bigint; name: string }> = [
    { value: 10_000_000_000n, name: "Kharab" },
    { value: 100_000_000n, name: "Arab" },
    { value: 10_000_000n, name: "Crore" },
    { value: 100_000n, name: "Lakh" },
    { value: 1_000n, name: "Thousand" },
  ];
  const parts: string[] = [];
  let remaining = n;
  for (const { value, name } of groups) {
    if (remaining >= value) {
      const count = remaining / value;
      remaining %= value;
      parts.push(`${wordsSouthAsian(count)} ${name}`);
    }
  }
  if (remaining > 0n) parts.push(underThousand(Number(remaining)));
  return parts.join(" ").trim();
}

const CURRENCY_WORDS: Record<string, { major: string; minor: string; southAsian?: boolean }> = {
  PKR: { major: "Rupees", minor: "Paisa", southAsian: true },
  INR: { major: "Rupees", minor: "Paise", southAsian: true },
  USD: { major: "Dollars", minor: "Cents" },
  EUR: { major: "Euros", minor: "Cents" },
  GBP: { major: "Pounds", minor: "Pence" },
  AED: { major: "Dirhams", minor: "Fils" },
  SAR: { major: "Riyals", minor: "Halalas" },
};

/**
 * "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy
 * Eight Paisa Only" — the line every accounting document carries.
 */
export function amountInWords(value: Numericish, currency = "PKR"): string {
  const code = currency.toUpperCase();
  const config = CURRENCY_WORDS[code] ?? { major: code, minor: "Cents" };
  const rounded = round(value, 2);
  const negative = rounded.isNegative();
  const absolute = rounded.abs();

  const majorPart = BigInt(absolute.floor().toFixed(0));
  const minorPart = Number(absolute.minus(absolute.floor()).times(100).toFixed(0));

  const toWords = config.southAsian ? wordsSouthAsian : wordsInternational;
  const majorWords = toWords(majorPart);

  let text = `${config.major} ${majorWords}`;
  if (minorPart > 0) {
    text += ` and ${underThousand(minorPart)} ${config.minor}`;
  }
  text += " Only";
  return negative ? `Minus ${text}` : text;
}

// ---------------------------------------------------------------------------
// Line-item arithmetic — one implementation, used by every document type
// ---------------------------------------------------------------------------

export type DiscountKind = "PERCENT" | "AMOUNT";

export interface LineInput {
  quantity: Numericish;
  rate: Numericish;
  discountType?: DiscountKind;
  discountValue?: Numericish;
  /** Tax percentage, e.g. 18 for 18%. */
  taxPercent?: Numericish;
}

export interface LineAmounts {
  /** quantity × rate */
  gross: Decimal;
  discountAmount: Decimal;
  /** gross − discount: the tax base */
  taxable: Decimal;
  taxAmount: Decimal;
  /** taxable + tax */
  lineTotal: Decimal;
}

export function calculateLine(input: LineInput): LineAmounts {
  const gross = toLedger(mul(input.quantity, input.rate));

  const discountAmount =
    input.discountType === "AMOUNT"
      ? toLedger(min(abs(input.discountValue ?? 0), gross))
      : toLedger(min(percentOf(gross, input.discountValue ?? 0), gross));

  const taxable = toLedger(sub(gross, discountAmount));
  const taxAmount = toLedger(percentOf(taxable, input.taxPercent ?? 0));
  const lineTotal = toLedger(add(taxable, taxAmount));

  return { gross, discountAmount, taxable, taxAmount, lineTotal };
}

export interface DocumentTotals {
  subtotal: Decimal;
  discountTotal: Decimal;
  taxTotal: Decimal;
  total: Decimal;
  /** Tax broken out per rate, for the PDF and the tax reports. */
  taxBreakdown: Array<{ taxRateId: string | null; name: string; percent: Decimal; amount: Decimal }>;
}

export interface TotalsLine extends LineInput {
  taxRateId?: string | null;
  taxName?: string;
}

export function calculateDocumentTotals(lines: readonly TotalsLine[]): DocumentTotals {
  let subtotal = new Decimal(0);
  let discountTotal = new Decimal(0);
  let taxTotal = new Decimal(0);
  const byRate = new Map<string, { taxRateId: string | null; name: string; percent: Decimal; amount: Decimal }>();

  for (const line of lines) {
    const amounts = calculateLine(line);
    subtotal = subtotal.plus(amounts.gross);
    discountTotal = discountTotal.plus(amounts.discountAmount);
    taxTotal = taxTotal.plus(amounts.taxAmount);

    if (!amounts.taxAmount.isZero()) {
      const key = line.taxRateId ?? `pct:${D(line.taxPercent ?? 0).toString()}`;
      const existing = byRate.get(key);
      if (existing) {
        existing.amount = existing.amount.plus(amounts.taxAmount);
      } else {
        byRate.set(key, {
          taxRateId: line.taxRateId ?? null,
          name: line.taxName ?? `Tax ${D(line.taxPercent ?? 0).toString()}%`,
          percent: D(line.taxPercent ?? 0),
          amount: amounts.taxAmount,
        });
      }
    }
  }

  return {
    subtotal: toLedger(subtotal),
    discountTotal: toLedger(discountTotal),
    taxTotal: toLedger(taxTotal),
    total: toLedger(subtotal.minus(discountTotal).plus(taxTotal)),
    taxBreakdown: [...byRate.values()].map((t) => ({ ...t, amount: toLedger(t.amount) })),
  };
}

export { Decimal };
