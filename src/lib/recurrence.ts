import type { RecurrenceFrequency } from "@/lib/validations/expenses";

/**
 * The next run after `from` for a frequency. Month steps keep the day of the
 * start date where the month has it, and clamp to the month's last day where it
 * does not (31 Jan → 28 Feb → 31 Mar), as QuickBooks and Xero do.
 */
export function nextRun(from: Date, frequency: RecurrenceFrequency, anchorDay: number = from.getUTCDate()): Date {
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth();
  const d = from.getUTCDate();
  if (frequency === "WEEKLY") return new Date(Date.UTC(y, m, d + 7));
  if (frequency === "FORTNIGHTLY") return new Date(Date.UTC(y, m, d + 14));
  const months = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 }[frequency];
  const target = new Date(Date.UTC(y, m + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(anchorDay, last)));
}

/** Every run date from `next` up to and including `today`, stopping at `end`. Capped so a bad date cannot loop forever. */
export function dueRuns(next: Date, frequency: RecurrenceFrequency, today: Date, end: Date | null, anchorDay: number, cap = 120): Date[] {
  const out: Date[] = [];
  let at = next;
  while (at <= today && (!end || at <= end) && out.length < cap) {
    out.push(at);
    at = nextRun(at, frequency, anchorDay);
  }
  return out;
}
