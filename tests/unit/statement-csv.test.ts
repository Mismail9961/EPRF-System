import { describe, expect, it } from "vitest";

import { allocateOldestFirst } from "@/lib/allocation";
import { guessMapping, mapStatementRows, parseStatementAmount, parseStatementDate } from "@/lib/statement-csv";

describe("statement dates", () => {
  it("reads ISO, day-first, month-first and named months", () => {
    expect(parseStatementDate("2026-03-31", "DMY")).toBe("2026-03-31");
    expect(parseStatementDate("31/03/2026", "DMY")).toBe("2026-03-31");
    expect(parseStatementDate("03/31/2026", "MDY")).toBe("2026-03-31");
    expect(parseStatementDate("31-Mar-2026", "MDY")).toBe("2026-03-31");
    expect(parseStatementDate("5 Jan 26", "DMY")).toBe("2026-01-05");
    expect(parseStatementDate("2026-03-31T10:00:00", "DMY")).toBe("2026-03-31");
  });
  it("rejects impossible dates", () => {
    expect(parseStatementDate("31/02/2026", "DMY")).toBeNull();
    expect(parseStatementDate("13/13/2026", "DMY")).toBeNull();
    expect(parseStatementDate("yesterday", "DMY")).toBeNull();
  });
});

describe("statement amounts", () => {
  it("reads signs, brackets, DR/CR and currency codes", () => {
    expect(parseStatementAmount("1,234.50")).toBe("1234.5");
    expect(parseStatementAmount("-50")).toBe("-50");
    expect(parseStatementAmount("(1,000.00)")).toBe("-1000");
    expect(parseStatementAmount("250.00 DR")).toBe("-250");
    expect(parseStatementAmount("250.00 CR")).toBe("250");
    expect(parseStatementAmount("PKR 1,200")).toBe("1200");
    expect(parseStatementAmount("")).toBe("0");
    expect(parseStatementAmount("abc")).toBeNull();
  });
});

describe("mapping rows", () => {
  const header = ["Txn Date", "Narration", "Chq/Ref", "Withdrawal", "Deposit", "Balance"];
  const rows = [header, ["01/03/2026", "Opening cash deposit", "", "", "50,000.00", "50,000.00"], ["02/03/2026", "Bank charges", "", "150.00", "", "49,850.00"], ["", "", "", "", "", ""], ["bad", "x", "", "1", "", ""]];

  it("guesses debit/credit columns from the header", () => {
    expect(guessMapping(header)).toMatchObject({ date: 0, description: 1, reference: 2, amount: null, debit: 3, credit: 4 });
  });

  it("signs money in positive and money out negative, skips blanks and reports bad rows", () => {
    const { lines, errors } = mapStatementRows(rows, { date: 0, description: 1, reference: 2, amount: null, debit: 3, credit: 4, dateOrder: "DMY", hasHeader: true });
    expect(lines).toEqual([
      { date: "2026-03-01", description: "Opening cash deposit", reference: "", amount: "50000" },
      { date: "2026-03-02", description: "Bank charges", reference: "", amount: "-150" },
    ]);
    expect(errors).toEqual(['Row 5: "bad" is not a date.']);
  });
});

describe("allocation", () => {
  it("fills the oldest documents first and leaves the rest unapplied", () => {
    const { amounts, unapplied } = allocateOldestFirst("1500", [{ id: "a", open: "1000" }, { id: "b", open: "300" }, { id: "c", open: "900" }]);
    expect(amounts.get("a")?.toFixed(2)).toBe("1000.00");
    expect(amounts.get("b")?.toFixed(2)).toBe("300.00");
    expect(amounts.get("c")?.toFixed(2)).toBe("200.00");
    expect(unapplied.toFixed(2)).toBe("0.00");
    const over = allocateOldestFirst("2000", [{ id: "a", open: "1000" }]);
    expect(over.unapplied.toFixed(2)).toBe("1000.00");
  });
});
