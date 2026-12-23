import { D, type Decimal, type Numericish } from "@/lib/money";

/**
 * Pure date-window helpers for the dashboard. Every date here is UTC midnight,
 * matching the `@db.Date` columns the ledger stores.
 */

export interface MonthWindow {
  /** "2026-12" */
  key: string;
  /** "Dec 2026" */
  label: string;
  /** "Dec" — for a narrow axis. */
  short: string;
  from: Date;
  to: Date;
}

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** Today's calendar date in a timezone, as UTC midnight. */
export function todayIn(timezone: string, now: Date = new Date()): Date {
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now);
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return utc(y, m - 1, d);
}

/** First day of the fiscal year that contains `today`. `startMonth` is 1–12. */
export function fiscalYearStart(startMonth: number, today: Date): Date {
  const month = today.getUTCMonth() + 1;
  const year = today.getUTCFullYear();
  return utc(month >= startMonth ? year : year - 1, startMonth - 1, 1);
}

/** The `count` calendar months ending with the month of `today`, oldest first. */
export function trailingMonths(today: Date, count: number): MonthWindow[] {
  const out: MonthWindow[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const from = utc(today.getUTCFullYear(), today.getUTCMonth() - i, 1);
    const to = utc(from.getUTCFullYear(), from.getUTCMonth() + 1, 0);
    const y = from.getUTCFullYear();
    const m = from.getUTCMonth();
    out.push({
      key: `${y}-${String(m + 1).padStart(2, "0")}`,
      label: from.toLocaleString("en", { month: "short", year: "numeric", timeZone: "UTC" }),
      short: from.toLocaleString("en", { month: "short", timeZone: "UTC" }),
      from,
      to,
    });
  }
  return out;
}

export const monthKey = (date: Date): string =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;

/** Sum dated amounts into the given months. Amounts outside every month are dropped. */
export function sumByMonth(
  rows: readonly { date: Date; amount: Numericish }[],
  months: readonly MonthWindow[],
): Map<string, Decimal> {
  const out = new Map<string, Decimal>(months.map((m) => [m.key, D(0)]));
  for (const r of rows) {
    const key = monthKey(r.date);
    const current = out.get(key);
    if (current) out.set(key, current.plus(D(r.amount)));
  }
  return out;
}
