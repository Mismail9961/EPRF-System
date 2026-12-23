import { D, type Decimal, sum } from "@/lib/money";

/** Pure figures behind /analytics. */
export interface MonthFigures {
  key: string;
  revenue: Decimal;
  cogs: Decimal;
  /** Everything else on the profit and loss: other income less other costs. */
  net: Decimal;
  /** Change in cash and bank. */
  cash: Decimal;
}

export const marginOf = (revenue: Decimal, cogs: Decimal): Decimal | null => (revenue.greaterThan(0) ? revenue.minus(cogs).times(100).dividedBy(revenue).toDecimalPlaces(1) : null);

/** Percent change. Null when there is nothing meaningful to compare with. */
export const growth = (now: Decimal, before: Decimal): Decimal | null => (before.greaterThan(0) ? now.minus(before).times(100).dividedBy(before).toDecimalPlaces(1) : null);

/**
 * Months the cash would last at the average burn of the given months. Null
 * when cash did not fall: there is no burn to divide by.
 */
export function runway(cash: Decimal, changes: readonly Decimal[]): { months: Decimal | null; average: Decimal } {
  const average = changes.length ? sum(changes).dividedBy(changes.length) : D(0);
  if (!average.isNegative() || average.isZero()) return { months: null, average };
  return { months: cash.lessThanOrEqualTo(0) ? D(0) : cash.dividedBy(average.negated()).toDecimalPlaces(1), average };
}

/** The largest few and one row for the rest, so the list always adds up to the whole. */
export function topWithRest<T extends { amount: Decimal }>(rows: readonly T[], keep: number): { top: T[]; rest: { count: number; amount: Decimal } | null } {
  const sorted = [...rows].sort((a, b) => b.amount.comparedTo(a.amount));
  const rest = sorted.slice(keep);
  return { top: sorted.slice(0, keep), rest: rest.length ? { count: rest.length, amount: sum(rest.map((r) => r.amount)) } : null };
}
