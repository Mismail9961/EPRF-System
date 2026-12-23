import { describe, expect, it } from "vitest";

import { D } from "@/lib/money";
import { buildPurchaseLines, buildSupplierAdvanceApplicationLines } from "@/server/posting/purchase";
import { prepareLines } from "@/server/services/ledger";

type Lines = ReturnType<typeof buildPurchaseLines>;
const accounts = { payable: "AP", supplierAdvances: "SADV" };
const dr = (lines: Lines, acc: string) => lines.filter((l) => l.accountId === acc && l.debit).reduce((a, l) => a.plus(D(l.debit!)), D(0)).toFixed(2);
const cr = (lines: Lines, acc: string) => lines.filter((l) => l.accountId === acc && l.credit).reduce((a, l) => a.plus(D(l.credit!)), D(0)).toFixed(2);
const balanced = (lines: Lines) => {
  const r = prepareLines(lines);
  expect(r.totalDebit).toBe(r.totalCredit);
  return r;
};

describe("purchase posting", () => {
  it("bill: Dr stock, GRNI and expense, Dr Input Tax tagged with the rate, Cr AP for the total on the supplier", () => {
    const lines = buildPurchaseLines({
      type: "BILL",
      partyId: "S1",
      number: "BILL-0001",
      charges: [
        { accountId: "INV", amount: "12000" },
        { accountId: "GRNI", amount: "3000" },
        { accountId: "RENT", amount: "5000" },
      ],
      tax: [{ taxRateId: "GST18", accountId: "IN", amount: "2700" }],
      accounts,
    });
    balanced(lines);
    expect(dr(lines, "INV")).toBe("12000.00");
    expect(dr(lines, "GRNI")).toBe("3000.00");
    expect(dr(lines, "RENT")).toBe("5000.00");
    expect(dr(lines, "IN")).toBe("2700.00");
    expect(cr(lines, "AP")).toBe("22700.00");
    expect(lines.find((l) => l.accountId === "IN")?.taxRateId).toBe("GST18");
    expect(lines.find((l) => l.accountId === "AP")?.partyId).toBe("S1");
  });

  it("bill: a negative rounding charge is written as a credit and AP still balances", () => {
    const lines = buildPurchaseLines({
      type: "BILL",
      partyId: "S1",
      number: "BILL-0002",
      charges: [{ accountId: "INV", amount: "100.0001" }, { accountId: "ROUND", amount: "-0.0001" }],
      accounts,
    });
    balanced(lines);
    expect(cr(lines, "ROUND")).toBe("0.00");
    expect(lines.find((l) => l.accountId === "ROUND")?.credit).toBe("0.0001");
    expect(cr(lines, "AP")).toBe("100.00");
  });

  it("arrears bill posts like a bill", () => {
    const lines = buildPurchaseLines({ type: "ARREARS_BILL", partyId: "S1", number: "ABL-1", charges: [{ accountId: "COGS", amount: "800" }], accounts });
    balanced(lines);
    expect(dr(lines, "COGS")).toBe("800.00");
    expect(cr(lines, "AP")).toBe("800.00");
  });

  it("advance bill: Dr Supplier Advances / Cr AP, whatever account the line carries", () => {
    const lines = buildPurchaseLines({ type: "ADVANCE_BILL", partyId: "S1", number: "ADB-1", charges: [{ accountId: "ANY", amount: "50000" }], accounts });
    balanced(lines);
    expect(dr(lines, "SADV")).toBe("50000.00");
    expect(dr(lines, "ANY")).toBe("0.00");
    expect(cr(lines, "AP")).toBe("50000.00");
  });

  it("refund bill: Dr AP / Cr GRNI and expense, Cr Input Tax", () => {
    const lines = buildPurchaseLines({
      type: "REFUND_BILL",
      partyId: "S1",
      number: "RBL-1",
      charges: [{ accountId: "GRNI", amount: "1000" }, { accountId: "RENT", amount: "200" }],
      tax: [{ taxRateId: "GST18", accountId: "IN", amount: "216" }],
      accounts,
    });
    balanced(lines);
    expect(dr(lines, "AP")).toBe("1416.00");
    expect(cr(lines, "GRNI")).toBe("1000.00");
    expect(cr(lines, "RENT")).toBe("200.00");
    expect(cr(lines, "IN")).toBe("216.00");
  });

  it("GRN: Dr Inventory / Cr GRNI at the costed value, no AP", () => {
    const lines = buildPurchaseLines({ type: "GOODS_RECEIVED_NOTE", partyId: "S1", number: "GRN-1", stock: [{ debitAccountId: "INV", creditAccountId: "GRNI", value: "9500.5" }], accounts });
    balanced(lines);
    expect(dr(lines, "INV")).toBe("9500.50");
    expect(cr(lines, "GRNI")).toBe("9500.50");
    expect(lines.some((l) => l.accountId === "AP")).toBe(false);
  });

  it("return GRN: Dr GRNI / Cr Inventory", () => {
    const lines = buildPurchaseLines({ type: "RETURN_GOODS_RECEIVED_NOTE", partyId: "S1", number: "RGRN-1", stock: [{ debitAccountId: "GRNI", creditAccountId: "INV", value: "400" }], accounts });
    balanced(lines);
    expect(dr(lines, "GRNI")).toBe("400.00");
    expect(cr(lines, "INV")).toBe("400.00");
  });

  it("GRN then bill then return GRN then refund bill nets GRNI to zero", () => {
    const grn = buildPurchaseLines({ type: "GOODS_RECEIVED_NOTE", partyId: "S1", number: "GRN-2", stock: [{ debitAccountId: "INV", creditAccountId: "GRNI", value: "1000" }], accounts });
    const bill = buildPurchaseLines({ type: "BILL", partyId: "S1", number: "BILL-3", charges: [{ accountId: "GRNI", amount: "1000" }], accounts });
    const ret = buildPurchaseLines({ type: "RETURN_GOODS_RECEIVED_NOTE", partyId: "S1", number: "RGRN-2", stock: [{ debitAccountId: "GRNI", creditAccountId: "INV", value: "1000" }], accounts });
    const refund = buildPurchaseLines({ type: "REFUND_BILL", partyId: "S1", number: "RBL-2", charges: [{ accountId: "GRNI", amount: "1000" }], accounts });
    const all = [...grn, ...bill, ...ret, ...refund];
    expect(D(dr(all, "GRNI")).minus(D(cr(all, "GRNI"))).toFixed(2)).toBe("0.00");
    expect(D(dr(all, "AP")).minus(D(cr(all, "AP"))).toFixed(2)).toBe("0.00");
    expect(D(dr(all, "INV")).minus(D(cr(all, "INV"))).toFixed(2)).toBe("0.00");
  });

  it("applying a supplier advance: Dr AP / Cr Supplier Advances in base currency", () => {
    const lines = buildSupplierAdvanceApplicationLines({ amount: "100", rate: "280.5", partyId: "S1", supplierAdvances: "SADV", payable: "AP", memo: "ADB-1 to BILL-1" });
    balanced(lines);
    expect(dr(lines, "AP")).toBe("28050.00");
    expect(cr(lines, "SADV")).toBe("28050.00");
  });
});
