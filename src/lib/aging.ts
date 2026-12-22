import { D, type Decimal, type Numericish } from "@/lib/money";

export const AGING_BUCKETS = ["Current", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

const DAY = 86_400_000;

/** Days past due, counted in whole UTC days. Not yet due → 0 or less. */
export function daysOverdue(dueDate: Date | null, asAt: Date): number {
  if (!dueDate) return 0;
  return Math.floor((Date.UTC(asAt.getUTCFullYear(), asAt.getUTCMonth(), asAt.getUTCDate()) - Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate())) / DAY);
}

export function bucketFor(dueDate: Date | null, asAt: Date): AgingBucket {
  const d = daysOverdue(dueDate, asAt);
  if (d <= 0) return "Current";
  if (d <= 30) return "1-30 days";
  if (d <= 60) return "31-60 days";
  if (d <= 90) return "61-90 days";
  return "Over 90 days";
}

/** Sum open amounts into the standard buckets (QuickBooks/Xero aging). */
export function ageItems(items: readonly { dueDate: Date | null; open: Numericish }[], asAt: Date): Record<AgingBucket, Decimal> {
  const out = Object.fromEntries(AGING_BUCKETS.map((b) => [b, D(0)])) as Record<AgingBucket, Decimal>;
  for (const i of items) {
    const b = bucketFor(i.dueDate, asAt);
    out[b] = out[b].plus(D(i.open));
  }
  return out;
}
