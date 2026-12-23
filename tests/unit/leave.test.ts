import { describe, expect, it } from "vitest";

import { countByYear, leaveDates, weeklyOffDays } from "@/lib/leave";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("leave days", () => {
  it("reads the working week from working days per month", () => {
    expect(weeklyOffDays(22)).toEqual([0, 6]);
    expect(weeklyOffDays(26)).toEqual([0]);
    expect(weeklyOffDays(30)).toEqual([]);
  });

  it("skips weekly off days and counts both ends", () => {
    // 2026-12-18 is a Friday; 21 a Monday.
    expect(leaveDates(d("2026-12-18"), d("2026-12-21"), [0, 6])).toHaveLength(2);
    expect(leaveDates(d("2026-12-18"), d("2026-12-21"), [0])).toHaveLength(3);
    expect(leaveDates(d("2026-12-20"), d("2026-12-20"), [0])).toHaveLength(0);
  });

  it("splits a request over new year between the two entitlements", () => {
    const c = countByYear(leaveDates(d("2026-12-30"), d("2027-01-02"), [0]));
    expect(c.get(2026)).toBe(2);
    expect(c.get(2027)).toBe(2);
  });
});
