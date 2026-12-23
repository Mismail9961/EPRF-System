import { describe, expect, it } from "vitest";

import { dueRuns, nextRun } from "@/lib/recurrence";
import { buildExpenseLines } from "@/server/posting/expense";
import { prepareLines } from "@/server/services/ledger";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

describe("expense posting", () => {
  it("Dr expense and input tax, Cr bank for the total", () => {
    const lines = buildExpenseLines({
      number: "EXP-0001",
      expenseAccountId: "RENT",
      bankLedgerAccountId: "BANK",
      amount: "10000",
      tax: { taxRateId: "GST16", accountId: "IN", amount: "1600" },
      partyId: "S1",
      description: "Office rent",
    });
    const r = prepareLines(lines);
    expect(r.totalDebit).toBe(r.totalCredit);
    expect(lines.find((l) => l.accountId === "RENT")?.debit).toBe("10000.0000");
    expect(lines.find((l) => l.accountId === "IN")?.debit).toBe("1600.0000");
    expect(lines.find((l) => l.accountId === "IN")?.taxRateId).toBe("GST16");
    expect(lines.find((l) => l.accountId === "BANK")?.credit).toBe("11600.0000");
  });

  it("without tax: two lines, still balanced", () => {
    const lines = buildExpenseLines({ number: "EXP-2", expenseAccountId: "FUEL", bankLedgerAccountId: "CASH", amount: "2500.5" });
    expect(lines).toHaveLength(2);
    const r = prepareLines(lines);
    expect(r.totalDebit).toBe(r.totalCredit);
  });
});

describe("recurrence", () => {
  it("steps weeks and fortnights by days", () => {
    expect(iso(nextRun(d("2026-12-28"), "WEEKLY"))).toBe("2027-01-04");
    expect(iso(nextRun(d("2026-12-28"), "FORTNIGHTLY"))).toBe("2027-01-11");
  });

  it("keeps the start day across months, clamping to month end", () => {
    expect(iso(nextRun(d("2026-01-31"), "MONTHLY", 31))).toBe("2026-02-28");
    expect(iso(nextRun(d("2026-02-28"), "MONTHLY", 31))).toBe("2026-03-31");
    expect(iso(nextRun(d("2028-01-31"), "MONTHLY", 31))).toBe("2028-02-29");
    expect(iso(nextRun(d("2026-11-30"), "QUARTERLY", 30))).toBe("2027-02-28");
    expect(iso(nextRun(d("2026-08-31"), "HALF_YEARLY", 31))).toBe("2027-02-28");
    expect(iso(nextRun(d("2024-02-29"), "YEARLY", 29))).toBe("2025-02-28");
  });

  it("lists every run due up to today and stops at the end date", () => {
    const runs = dueRuns(d("2026-09-15"), "MONTHLY", d("2026-12-23"), null, 15);
    expect(runs.map(iso)).toEqual(["2026-09-15", "2026-10-15", "2026-11-15", "2026-12-15"]);
    const ended = dueRuns(d("2026-09-15"), "MONTHLY", d("2026-12-23"), d("2026-10-31"), 15);
    expect(ended.map(iso)).toEqual(["2026-09-15", "2026-10-15"]);
    expect(dueRuns(d("2027-01-15"), "MONTHLY", d("2026-12-23"), null, 15)).toEqual([]);
  });
});
