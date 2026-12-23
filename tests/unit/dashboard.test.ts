import { describe, expect, it } from "vitest";

import { fiscalYearStart, monthKey, sumByMonth, todayIn, trailingMonths } from "@/lib/dashboard";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("dashboard date windows", () => {
  it("finds the fiscal year start on either side of the start month", () => {
    expect(fiscalYearStart(7, d("2026-12-23"))).toEqual(d("2026-07-01"));
    expect(fiscalYearStart(7, d("2026-07-01"))).toEqual(d("2026-07-01"));
    expect(fiscalYearStart(7, d("2026-06-30"))).toEqual(d("2025-07-01"));
    expect(fiscalYearStart(1, d("2026-01-01"))).toEqual(d("2026-01-01"));
  });

  it("lists twelve months ending this month, oldest first, across a year boundary", () => {
    const months = trailingMonths(d("2026-03-15"), 12);
    expect(months).toHaveLength(12);
    expect(months[0]?.key).toBe("2025-04");
    expect(months[11]?.key).toBe("2026-03");
    expect(months[10]?.from).toEqual(d("2026-02-01"));
    expect(months[10]?.to).toEqual(d("2026-02-28"));
    expect(months[11]?.label).toBe("Mar 2026");
  });

  it("sums exact decimals into their month and drops dates outside the window", () => {
    const months = trailingMonths(d("2026-12-23"), 2);
    const totals = sumByMonth(
      [
        { date: d("2026-11-01"), amount: "0.1" },
        { date: d("2026-11-30"), amount: "0.2" },
        { date: d("2026-12-05"), amount: "-5" },
        { date: d("2026-10-31"), amount: "999" },
      ],
      months,
    );
    expect(totals.get("2026-11")?.toString()).toBe("0.3");
    expect(totals.get("2026-12")?.toString()).toBe("-5");
    expect(totals.has("2026-10")).toBe(false);
  });

  it("reads today's date in the organisation's timezone", () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in Karachi (UTC+5).
    const instant = new Date("2026-12-31T20:00:00Z");
    expect(todayIn("Asia/Karachi", instant)).toEqual(d("2027-01-01"));
    expect(todayIn("UTC", instant)).toEqual(d("2026-12-31"));
    expect(monthKey(d("2027-01-01"))).toBe("2027-01");
  });
});
