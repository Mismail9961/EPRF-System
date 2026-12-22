import { describe, expect, it } from "vitest";

import { UnbalancedJournalError } from "@/lib/errors";
import { prepareLines } from "@/server/services/ledger";

describe("prepareLines", () => {
  it("accepts a balanced entry and totals both sides", () => {
    const r = prepareLines([
      { accountId: "ar", debit: "1180" },
      { accountId: "sales", credit: "1000" },
      { accountId: "tax", credit: "180" },
    ]);
    expect(r.totalDebit).toBe("1180.0000");
    expect(r.totalCredit).toBe("1180.0000");
    expect(r.prepared).toHaveLength(3);
  });

  it("rejects an unbalanced entry", () => {
    expect(() => prepareLines([{ accountId: "a", debit: "100" }, { accountId: "b", credit: "99.99" }])).toThrow(UnbalancedJournalError);
  });

  it("balances at 4 dp, not floating point", () => {
    const r = prepareLines([
      { accountId: "a", debit: "0.1" },
      { accountId: "a", debit: "0.2" },
      { accountId: "b", credit: "0.3" },
    ]);
    expect(r.totalDebit).toBe("0.3000");
  });

  it("rejects one-line, two-sided, empty and negative lines", () => {
    expect(() => prepareLines([{ accountId: "a", debit: "1" }])).toThrow();
    expect(() => prepareLines([{ accountId: "a", debit: "1", credit: "1" }, { accountId: "b", credit: "0" }])).toThrow(/both/);
    expect(() => prepareLines([{ accountId: "a" }, { accountId: "b", credit: "1" }])).toThrow(/no amount/);
    expect(() => prepareLines([{ accountId: "a", debit: "-1" }, { accountId: "b", credit: "-1" }])).toThrow(/negative/);
  });
});
