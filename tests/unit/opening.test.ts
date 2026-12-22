import { describe, expect, it } from "vitest";

import { sum } from "@/lib/money";
import { buildOpeningLines } from "@/server/posting/opening";
import { prepareLines } from "@/server/services/ledger";

const balanced = (lines: ReturnType<typeof buildOpeningLines>) => {
  const dr = sum(lines.map((l) => String(l.debit ?? 0)));
  const cr = sum(lines.map((l) => String(l.credit ?? 0)));
  return dr.equals(cr);
};

describe("opening balances", () => {
  it("sends the difference to Opening Balance Equity as a credit", () => {
    const lines = buildOpeningLines(
      [
        { accountId: "cash", debit: "50,000", credit: "" },
        { accountId: "fixed", debit: "200000", credit: "" },
        { accountId: "loan", debit: "", credit: "100000" },
      ],
      "obe",
    );
    expect(balanced(lines)).toBe(true);
    expect(lines.at(-1)).toMatchObject({ accountId: "obe", credit: "150000.0000" });
    expect(() => prepareLines(lines)).not.toThrow();
  });

  it("debits Opening Balance Equity when credits are larger", () => {
    const lines = buildOpeningLines([{ accountId: "loan", debit: "", credit: "75.5" }, { accountId: "cash", debit: "10", credit: "" }], "obe");
    expect(lines.at(-1)).toMatchObject({ accountId: "obe", debit: "65.5000" });
    expect(balanced(lines)).toBe(true);
  });

  it("nets a two-sided entry and skips zero lines", () => {
    const lines = buildOpeningLines(
      [
        { accountId: "a", debit: "100", credit: "40" },
        { accountId: "b", debit: "", credit: "60" },
        { accountId: "c", debit: "0", credit: "" },
      ],
      "obe",
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ accountId: "a", debit: "60.0000" });
  });
});

import { buildPartyOpeningLines } from "@/server/posting/party-opening";

describe("party opening balances", () => {
  const ids = { partyId: "p1", receivableId: "ar", payableId: "ap", openingEquityId: "obe" };

  it("customer: Dr AR (with party) / Cr Opening Balance Equity", () => {
    const lines = buildPartyOpeningLines({ kind: "CUSTOMER", amount: "12500.50", ...ids });
    expect(prepareLines(lines).totalDebit).toBe("12500.5000");
    expect(lines[0]).toMatchObject({ accountId: "ar", debit: "12500.5000", partyId: "p1" });
    expect(lines[1]).toMatchObject({ accountId: "obe", credit: "12500.5000" });
  });

  it("supplier: Dr Opening Balance Equity / Cr AP (with party)", () => {
    const lines = buildPartyOpeningLines({ kind: "SUPPLIER", amount: "800", ...ids });
    expect(prepareLines(lines).totalCredit).toBe("800.0000");
    expect(lines[1]).toMatchObject({ accountId: "ap", credit: "800.0000", partyId: "p1" });
  });
});
