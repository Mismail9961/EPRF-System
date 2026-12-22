import { describe, expect, it } from "vitest";

import { calculateDocumentTotals } from "@/lib/money";
import { buildAdvanceApplicationLines, buildSalesLines } from "@/server/posting/sales";
import { prepareLines } from "@/server/services/ledger";

const accounts = { receivable: "AR", salesReturns: "SR", customerAdvances: "CADV" };
const dr = (lines: ReturnType<typeof buildSalesLines>, acc: string) => lines.filter((l) => l.accountId === acc && l.debit).reduce((a, l) => a + Number(l.debit), 0);
const cr = (lines: ReturnType<typeof buildSalesLines>, acc: string) => lines.filter((l) => l.accountId === acc && l.credit).reduce((a, l) => a + Number(l.credit), 0);
const balanced = (lines: ReturnType<typeof buildSalesLines>) => {
  const r = prepareLines(lines);
  expect(r.totalDebit).toBe(r.totalCredit);
  return r;
};

describe("sales posting", () => {
  // 10 × 1,500 less 10% = 13,500 + 18% = 2,430 → 15,930; and a service 1 × 5,000 at 0 tax.
  const totals = calculateDocumentTotals([
    { quantity: 10, rate: 1500, discountType: "PERCENT", discountValue: 10, taxPercent: 18, taxRateId: "GST18" },
    { quantity: 1, rate: 5000 },
  ]);

  it("computes the document totals", () => {
    expect(totals.subtotal.toFixed(2)).toBe("20000.00");
    expect(totals.discountTotal.toFixed(2)).toBe("1500.00");
    expect(totals.taxTotal.toFixed(2)).toBe("2430.00");
    expect(totals.total.toFixed(2)).toBe("20930.00");
  });

  it("invoice: Dr AR / Cr Sales per income account, Cr Output Tax tagged with the rate, Dr COGS / Cr Inventory", () => {
    const lines = buildSalesLines({
      type: "INVOICE",
      partyId: "C1",
      number: "INV-0001",
      revenue: [{ accountId: "SALES", amount: "13500" }, { accountId: "SERVICE", amount: "5000" }],
      tax: [{ taxRateId: "GST18", accountId: "OUT", amount: "2430" }],
      cost: [{ cogsAccountId: "COGS", inventoryAccountId: "INV", value: "10505" }],
      accounts,
    });
    balanced(lines);
    expect(dr(lines, "AR")).toBe(20930);
    expect(lines.find((l) => l.accountId === "AR")?.partyId).toBe("C1");
    expect(cr(lines, "SALES")).toBe(13500);
    expect(cr(lines, "SERVICE")).toBe(5000);
    expect(cr(lines, "OUT")).toBe(2430);
    expect(lines.find((l) => l.accountId === "OUT")?.taxRateId).toBe("GST18");
    expect(dr(lines, "COGS")).toBe(10505);
    expect(cr(lines, "INV")).toBe(10505);
  });

  it("merges lines that hit the same account", () => {
    const lines = buildSalesLines({ type: "INVOICE", partyId: "C1", number: "INV-2", revenue: [{ accountId: "SALES", amount: "100" }, { accountId: "SALES", amount: "50" }], accounts });
    expect(lines.filter((l) => l.accountId === "SALES")).toHaveLength(1);
    expect(cr(lines, "SALES")).toBe(150);
  });

  it("arrears invoice posts like an invoice", () => {
    const lines = buildSalesLines({ type: "ARREARS_INVOICE", partyId: "C1", number: "ARINV-1", revenue: [{ accountId: "SALES", amount: "1000" }], tax: [{ taxRateId: "T", accountId: "OUT", amount: "180" }], accounts });
    balanced(lines);
    expect(dr(lines, "AR")).toBe(1180);
  });

  it("advance invoice: Dr AR / Cr Customer Advances, never income", () => {
    const lines = buildSalesLines({ type: "ADVANCE_INVOICE", partyId: "C1", number: "AINV-1", revenue: [{ accountId: "SALES", amount: "50000" }], accounts });
    balanced(lines);
    expect(dr(lines, "AR")).toBe(50000);
    expect(cr(lines, "CADV")).toBe(50000);
    expect(cr(lines, "SALES")).toBe(0);
  });

  it("applying an advance: Dr Customer Advances / Cr AR", () => {
    const lines = buildAdvanceApplicationLines({ amount: "20000", partyId: "C1", customerAdvances: "CADV", receivable: "AR", memo: "AINV-1 to INV-1" });
    balanced(lines);
    expect(dr(lines, "CADV")).toBe(20000);
    expect(cr(lines, "AR")).toBe(20000);
  });

  it("refund invoice: Dr Sales Returns, Dr Output Tax / Cr AR", () => {
    const lines = buildSalesLines({ type: "REFUND_INVOICE", partyId: "C1", number: "CRN-1", revenue: [{ accountId: "SALES", amount: "1350" }], tax: [{ taxRateId: "GST18", accountId: "OUT", amount: "243" }], accounts });
    balanced(lines);
    expect(dr(lines, "SR")).toBe(1350);
    expect(dr(lines, "OUT")).toBe(243);
    expect(cr(lines, "AR")).toBe(1593);
  });

  it("delivery note: Dr COGS / Cr Inventory only", () => {
    const lines = buildSalesLines({ type: "DELIVERY_NOTE", partyId: "C1", number: "DN-1", cost: [{ cogsAccountId: "COGS", inventoryAccountId: "INV", value: "4202" }], accounts });
    balanced(lines);
    expect(lines).toHaveLength(2);
    expect(dr(lines, "COGS")).toBe(4202);
    expect(cr(lines, "INV")).toBe(4202);
  });

  it("return delivery note: Dr Inventory / Cr COGS", () => {
    const lines = buildSalesLines({ type: "RETURN_DELIVERY_NOTE", partyId: "C1", number: "RDN-1", cost: [{ cogsAccountId: "COGS", inventoryAccountId: "INV", value: "1050.5" }], accounts });
    balanced(lines);
    expect(dr(lines, "INV")).toBe(1050.5);
    expect(cr(lines, "COGS")).toBe(1050.5);
  });

  it("foreign currency: converts each side and stays balanced", () => {
    const lines = buildSalesLines({
      type: "INVOICE",
      partyId: "C1",
      number: "INV-USD",
      rate: "278.3333",
      revenue: [{ accountId: "SALES", amount: "33.33" }, { accountId: "SALES2", amount: "66.67" }],
      tax: [{ taxRateId: "T", accountId: "OUT", amount: "18.01" }],
      accounts,
    });
    const r = balanced(lines);
    expect(r.totalDebit).toBe(lines.find((l) => l.accountId === "AR")?.debit);
  });
});
