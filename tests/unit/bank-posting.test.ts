import { describe, expect, it } from "vitest";

import { D } from "@/lib/money";
import { buildBankOpeningLines, buildPaymentLines, buildTransferLines } from "@/server/posting/bank";
import { prepareLines } from "@/server/services/ledger";

type Lines = ReturnType<typeof buildPaymentLines>;
const dr = (l: Lines, a: string) => l.filter((x) => x.accountId === a && x.debit).reduce((s, x) => s.plus(D(x.debit!)), D(0)).toFixed(2);
const cr = (l: Lines, a: string) => l.filter((x) => x.accountId === a && x.credit).reduce((s, x) => s.plus(D(x.credit!)), D(0)).toFixed(2);
const balanced = (l: Lines) => {
  const r = prepareLines(l);
  expect(r.totalDebit).toBe(r.totalCredit);
};
const receiveAcc = { bank: "BANK", withholding: "WHTR", unappliedControl: "AR", exchange: "FX" };
const payAcc = { bank: "BANK", withholding: "WHTP", unappliedControl: "AP", exchange: "FX" };

describe("payment posting", () => {
  it("receive with withholding: Dr Bank net, Dr WHT Receivable, Cr AR gross", () => {
    const l = buildPaymentLines({ direction: "RECEIVE", partyId: "C1", number: "RCPT-1", amount: "95500", withholding: "4500", rate: 1, allocations: [{ controlAccountId: "AR", amount: "100000", rate: 1 }], accounts: receiveAcc });
    balanced(l);
    expect(dr(l, "BANK")).toBe("95500.00");
    expect(dr(l, "WHTR")).toBe("4500.00");
    expect(cr(l, "AR")).toBe("100000.00");
    expect(l.find((x) => x.accountId === "AR")?.partyId).toBe("C1");
    expect(l.some((x) => x.accountId === "FX")).toBe(false);
  });

  it("receive more than allocated: the remainder stays as an AR credit (unapplied)", () => {
    const l = buildPaymentLines({ direction: "RECEIVE", partyId: "C1", number: "RCPT-2", amount: "15000", rate: 1, allocations: [{ controlAccountId: "AR", amount: "10000", rate: 1 }], accounts: receiveAcc });
    balanced(l);
    expect(cr(l, "AR")).toBe("15000.00");
  });

  it("foreign receipt at a better rate than the invoice: exchange gain", () => {
    // USD 100 invoiced at 278, received at 281.
    const l = buildPaymentLines({ direction: "RECEIVE", partyId: "C1", number: "RCPT-3", amount: "100", rate: "281", allocations: [{ controlAccountId: "AR", amount: "100", rate: "278" }], accounts: receiveAcc });
    balanced(l);
    expect(dr(l, "BANK")).toBe("28100.00");
    expect(cr(l, "AR")).toBe("27800.00");
    expect(cr(l, "FX")).toBe("300.00");
  });

  it("foreign receipt at a worse rate: exchange loss", () => {
    const l = buildPaymentLines({ direction: "RECEIVE", partyId: "C1", number: "RCPT-4", amount: "100", rate: "275", allocations: [{ controlAccountId: "AR", amount: "100", rate: "278" }], accounts: receiveAcc });
    balanced(l);
    expect(dr(l, "FX")).toBe("300.00");
  });

  it("pay with withholding: Dr AP gross, Cr Bank net, Cr WHT Payable", () => {
    const l = buildPaymentLines({ direction: "PAY", partyId: "S1", number: "PMT-1", amount: "47000", withholding: "3000", rate: 1, allocations: [{ controlAccountId: "AP", amount: "50000", rate: 1 }], accounts: payAcc });
    balanced(l);
    expect(dr(l, "AP")).toBe("50000.00");
    expect(cr(l, "BANK")).toBe("47000.00");
    expect(cr(l, "WHTP")).toBe("3000.00");
  });

  it("tags the withholding line, and only that line, with its rate, so tax reports can find it", () => {
    const l = buildPaymentLines({ direction: "PAY", partyId: "S1", number: "PMT-3", amount: "47000", withholding: "3000", withholdingTaxRateId: "WHT10", rate: 1, allocations: [{ controlAccountId: "AP", amount: "50000", rate: 1 }], accounts: payAcc });
    balanced(l);
    expect(l.filter((x) => x.taxRateId).map((x) => [x.accountId, x.taxRateId])).toEqual([["WHTP", "WHT10"]]);
  });

  it("foreign payment at a higher rate than the bill: exchange loss", () => {
    const l = buildPaymentLines({ direction: "PAY", partyId: "S1", number: "PMT-2", amount: "100", rate: "281", allocations: [{ controlAccountId: "AP", amount: "100", rate: "278" }], accounts: payAcc });
    balanced(l);
    expect(dr(l, "AP")).toBe("27800.00");
    expect(cr(l, "BANK")).toBe("28100.00");
    expect(dr(l, "FX")).toBe("300.00");
  });

  it("refund to a customer against a credit note: Dr AR / Cr Bank", () => {
    const l = buildPaymentLines({ direction: "PAY", partyId: "C1", number: "PMT-3", amount: "2000", rate: 1, allocations: [{ controlAccountId: "AR", amount: "2000", rate: 1 }], accounts: payAcc });
    balanced(l);
    expect(dr(l, "AR")).toBe("2000.00");
    expect(cr(l, "BANK")).toBe("2000.00");
  });

  it("refuses allocations above the payment", () => {
    expect(() => buildPaymentLines({ direction: "RECEIVE", partyId: "C1", number: "X", amount: "10", rate: 1, allocations: [{ controlAccountId: "AR", amount: "11", rate: 1 }], accounts: receiveAcc })).toThrow();
  });
});

describe("transfer and opening posting", () => {
  it("transfer with a fee: Dr destination, Dr charges, Cr source for both", () => {
    const l = buildTransferLines({ number: "TRF-1", fromLedgerAccountId: "HBL", toLedgerAccountId: "CASH", amount: "50000", fee: "150", feeAccountId: "CHG" });
    balanced(l);
    expect(dr(l, "CASH")).toBe("50000.00");
    expect(dr(l, "CHG")).toBe("150.00");
    expect(cr(l, "HBL")).toBe("50150.00");
  });

  it("opening balance: Dr bank / Cr equity, and the reverse when overdrawn", () => {
    const up = buildBankOpeningLines({ bankLedgerAccountId: "B", equityAccountId: "OBE", amount: "1000", memo: "Opening" });
    balanced(up);
    expect(dr(up, "B")).toBe("1000.00");
    const down = buildBankOpeningLines({ bankLedgerAccountId: "B", equityAccountId: "OBE", amount: "-250", memo: "Opening" });
    balanced(down);
    expect(cr(down, "B")).toBe("250.00");
    expect(buildBankOpeningLines({ bankLedgerAccountId: "B", equityAccountId: "OBE", amount: "0", memo: "x" })).toEqual([]);
  });
});
