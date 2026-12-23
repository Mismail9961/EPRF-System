import { describe, expect, it } from "vitest";

import { buildExpenseLines } from "@/server/posting/expense";
import { buildPayrollLines } from "@/server/posting/payroll";
import { buildPurchaseLines } from "@/server/posting/purchase";
import { buildSalesLines } from "@/server/posting/sales";
import { type JournalLineInput, prepareLines } from "@/server/services/ledger";

const balanced = (lines: JournalLineInput[]) => {
  const r = prepareLines(lines);
  expect(r.totalDebit).toBe(r.totalCredit);
};
const on = (lines: JournalLineInput[], accountId: string) =>
  lines.filter((l) => l.accountId === accountId).map((l) => ({ jobId: l.jobId ?? null, debit: Number(l.debit ?? 0), credit: Number(l.credit ?? 0) }));

describe("job tagging", () => {
  it("invoice: keeps revenue and cost apart per job, one receivable", () => {
    const lines = buildSalesLines({
      type: "INVOICE",
      partyId: "C1",
      number: "INV-1",
      revenue: [
        { accountId: "SALES", amount: "100", jobId: "J1" },
        { accountId: "SALES", amount: "50", jobId: "J2" },
        { accountId: "SALES", amount: "25", jobId: "J1" },
        { accountId: "SALES", amount: "10" },
      ],
      cost: [
        { cogsAccountId: "COGS", inventoryAccountId: "INV", value: "40", jobId: "J1" },
        { cogsAccountId: "COGS", inventoryAccountId: "INV", value: "5" },
      ],
      accounts: { receivable: "AR", salesReturns: "SR", customerAdvances: "ADV" },
    });
    balanced(lines);
    expect(on(lines, "SALES")).toEqual([
      { jobId: "J1", debit: 0, credit: 125 },
      { jobId: "J2", debit: 0, credit: 50 },
      { jobId: null, debit: 0, credit: 10 },
    ]);
    expect(on(lines, "COGS")).toEqual([{ jobId: "J1", debit: 40, credit: 0 }, { jobId: null, debit: 5, credit: 0 }]);
    expect(on(lines, "AR")).toEqual([{ jobId: null, debit: 185, credit: 0 }]);
  });

  it("bill: tags the cost, not the payable", () => {
    const lines = buildPurchaseLines({
      type: "BILL",
      partyId: "S1",
      number: "BILL-1",
      charges: [{ accountId: "SUBCON", amount: "70", jobId: "J1" }, { accountId: "SUBCON", amount: "30", jobId: "J2" }],
      accounts: { payable: "AP", supplierAdvances: "SADV" },
    });
    balanced(lines);
    expect(on(lines, "SUBCON")).toEqual([{ jobId: "J1", debit: 70, credit: 0 }, { jobId: "J2", debit: 30, credit: 0 }]);
    expect(on(lines, "AP")).toEqual([{ jobId: null, debit: 0, credit: 100 }]);
  });

  it("expense: tags the expense line only", () => {
    const lines = buildExpenseLines({ number: "EXP-1", expenseAccountId: "FUEL", bankLedgerAccountId: "CASH", amount: "20", tax: { taxRateId: "T", accountId: "ITAX", amount: "3.6" }, jobId: "J1" });
    balanced(lines);
    expect(on(lines, "FUEL")[0]?.jobId).toBe("J1");
    expect(on(lines, "ITAX")[0]?.jobId).toBeNull();
    expect(on(lines, "CASH")[0]?.jobId).toBeNull();
  });

  it("payroll: the whole cost of a tagged payslip goes to its job, not salaries payable", () => {
    const lines = buildPayrollLines({
      memo: "Payroll",
      accounts: { expense: "SAL", payable: "PAY", tax: "TAX", pf: "PF", loan: "LOAN" },
      slips: [
        { employeeId: "E1", jobId: "J1", netPay: "90", lines: [{ role: "basic", kind: "ADDITION", amount: "110" }, { role: "absence", kind: "DEDUCTION", amount: "10" }, { role: "tax", kind: "DEDUCTION", amount: "10" }] },
        { employeeId: "E2", netPay: "50", lines: [{ role: "basic", kind: "ADDITION", amount: "50" }] },
      ],
    });
    balanced(lines);
    expect(on(lines, "SAL")).toEqual([{ jobId: "J1", debit: 100, credit: 0 }, { jobId: null, debit: 50, credit: 0 }]);
    expect(on(lines, "PAY").every((l) => l.jobId === null)).toBe(true);
  });
});
