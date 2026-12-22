import { describe, expect, it } from "vitest";

import { ageItems, bucketFor, daysOverdue } from "@/lib/aging";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const asAt = d("2026-12-31");

describe("aging", () => {
  it("counts whole days past due", () => {
    expect(daysOverdue(d("2026-12-31"), asAt)).toBe(0);
    expect(daysOverdue(d("2026-12-30"), asAt)).toBe(1);
    expect(daysOverdue(d("2027-01-10"), asAt)).toBe(-10);
    expect(daysOverdue(null, asAt)).toBe(0);
  });

  it("puts each boundary in the right bucket", () => {
    expect(bucketFor(d("2026-12-31"), asAt)).toBe("Current");
    expect(bucketFor(d("2026-12-01"), asAt)).toBe("1-30 days"); // 30 days
    expect(bucketFor(d("2026-11-30"), asAt)).toBe("31-60 days"); // 31
    expect(bucketFor(d("2026-11-01"), asAt)).toBe("31-60 days"); // 60
    expect(bucketFor(d("2026-10-31"), asAt)).toBe("61-90 days"); // 61
    expect(bucketFor(d("2026-10-02"), asAt)).toBe("61-90 days"); // 90
    expect(bucketFor(d("2026-10-01"), asAt)).toBe("Over 90 days"); // 91
  });

  it("sums open amounts per bucket", () => {
    const a = ageItems(
      [
        { dueDate: d("2027-01-15"), open: "1000" },
        { dueDate: d("2026-12-20"), open: "250.50" },
        { dueDate: d("2026-12-15"), open: "249.50" },
        { dueDate: d("2026-06-30"), open: "5000" },
      ],
      asAt,
    );
    expect(a.Current.toFixed(2)).toBe("1000.00");
    expect(a["1-30 days"].toFixed(2)).toBe("500.00");
    expect(a["Over 90 days"].toFixed(2)).toBe("5000.00");
    expect(a["31-60 days"].isZero()).toBe(true);
  });
});
