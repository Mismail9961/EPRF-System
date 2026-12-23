/**
 * Which days of a leave request cost leave. Pure.
 *
 * There is no separate roster, so the working week follows the "working days
 * per month" payroll setting: about 22 is a five-day week, 26 a six-day week
 * (Sunday off), and 30 or more means every day is worked.
 */
export function weeklyOffDays(workingDaysPerMonth: number): number[] {
  if (workingDaysPerMonth >= 28) return [];
  if (workingDaysPerMonth >= 24) return [0];
  return [0, 6];
}

/** Every working day from `start` to `end` inclusive, as UTC midnights. */
export function leaveDates(start: Date, end: Date, offDays: readonly number[]): Date[] {
  const out: Date[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += 86_400_000) {
    const d = new Date(t);
    if (!offDays.includes(d.getUTCDay())) out.push(d);
  }
  return out;
}

/** How many of the dates fall in each calendar year; entitlements are yearly. */
export function countByYear(dates: readonly Date[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const d of dates) out.set(d.getUTCFullYear(), (out.get(d.getUTCFullYear()) ?? 0) + 1);
  return out;
}
