import { toIsoDate } from "@/lib/validations/common";

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** The date windows people ask for most. `yearStart` is the current fiscal year's first day. */
export function datePresets(today: Date, yearStart: Date, period: "range" | "asAt" | "now"): { label: string; from: string; to: string }[] {
  if (period === "now") return [];
  const y = today.getUTCFullYear();
  const mo = today.getUTCMonth();
  const lastYearStart = utc(yearStart.getUTCFullYear() - 1, yearStart.getUTCMonth(), 1);
  const lastYearEnd = new Date(yearStart.getTime() - 86_400_000);
  const quarter = Math.floor(mo / 3) * 3;
  const all: [string, Date, Date][] =
    period === "asAt"
      ? [["Today", yearStart, today], ["End of last month", yearStart, utc(y, mo, 0)], ["End of last fiscal year", lastYearStart, lastYearEnd]]
      : [["This month", utc(y, mo, 1), today], ["Last month", utc(y, mo - 1, 1), utc(y, mo, 0)], ["This quarter", utc(y, quarter, 1), today], ["This fiscal year", yearStart, today], ["Last fiscal year", lastYearStart, lastYearEnd]];
  return all.map(([label, from, to]) => ({ label, from: toIsoDate(from), to: toIsoDate(to) }));
}
