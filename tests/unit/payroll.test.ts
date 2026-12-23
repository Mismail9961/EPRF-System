import { describe, expect, it } from "vitest";

import { D } from "@/lib/money";
import { type PayslipInput, annualIncomeTax, calculatePayslip, workingDaysFor } from "@/lib/payroll";
import { buildLoanDisbursementLines, buildPayrollLines, buildSalaryPaymentLines } from "@/server/posting/payroll";
import { prepareLines } from "@/server/services/ledger";

const SLABS = [
  { from: "0", to: "600000", rate: "0", fixed: "0" },
  { from: "600000", to: "1200000", rate: "5", fixed: "0" },
  { from: "1200000", to: "2200000", rate: "15", fixed: "30000" },
  { from: "2200000", to: null, rate: "25", fixed: "180000" },
];

const base = (over: Partial<PayslipInput> = {}): PayslipInput => ({
  basic: "100000",
  periodsPerYear: 12,
  workingDays: "26",
  hoursPerDay: "8",
  daysInPeriod: 31,
  employedDays: 31,
  attendance: { absent: 0, halfDays: 0, late: 0, unpaidLeave: 0, overtimeHours: 0 },
  rules: { halfDayFactor: "0.5", lateDaysPerAbsent: 3, overtimeMultiplier: "1.5" },
  components: [
    { componentId: "hra", name: "House rent", kind: "ADDITION", calcType: "PERCENT_OF_BASIC", value: "45", isTaxable: true, affectsOvertime: false, sortOrder: 1 },
    { componentId: "med", name: "Medical", kind: "ADDITION", calcType: "PERCENT_OF_BASIC", value: "10", isTaxable: false, affectsOvertime: false, sortOrder: 2 },
  ],
  pfPercent: "0",
  taxSlabs: SLABS,
  loans: [],
  ...over,
});

describe("income tax slabs", () => {
  it("charges the slab's fixed amount plus its rate on the excess", () => {
    expect(annualIncomeTax("500000", SLABS).toFixed(2)).toBe("0.00");
    expect(annualIncomeTax("1000000", SLABS).toFixed(2)).toBe("20000.00");
    expect(annualIncomeTax("1740000", SLABS).toFixed(2)).toBe("111000.00");
    expect(annualIncomeTax("3000000", SLABS).toFixed(2)).toBe("380000.00");
  });
});

describe("payslip calculation", () => {
  it("a full month: allowances on basic, tax on taxable pay only", () => {
    const p = calculatePayslip(base());
    expect(p.basic.toFixed(2)).toBe("100000.00");
    expect(p.totalAdditions.toFixed(2)).toBe("55000.00");
    expect(p.grossPay.toFixed(2)).toBe("155000.00");
    // Taxable 145,000 × 12 = 1,740,000 → 111,000 a year → 9,250 a month.
    expect(p.lines.find((l) => l.role === "tax")?.amount.toFixed(2)).toBe("9250.00");
    expect(p.netPay.toFixed(2)).toBe("145750.00");
    expect(p.grossPay.minus(p.totalDeductions).equals(p.netPay)).toBe(true);
  });

  it("prorates a mid-month joiner", () => {
    const p = calculatePayslip(base({ employedDays: 16, components: [] }));
    expect(p.basic.toFixed(2)).toBe("51612.90");
  });

  it("prices unpaid days per working day: absences, half days and every third late", () => {
    const p = calculatePayslip(base({ components: [], taxSlabs: [], attendance: { absent: 2, halfDays: 2, late: 7, unpaidLeave: 1, overtimeHours: 0 } }));
    // 2 + 1 + 2 + 1 = 6 days × 100,000 / 26
    expect(p.unpaidDays.toString()).toBe("6");
    expect(p.lines.find((l) => l.role === "absence")?.amount.toFixed(2)).toBe("23076.92");
    expect(p.netPay.toFixed(2)).toBe("76923.08");
  });

  it("pays overtime on basic plus the allowances that count for it", () => {
    const p = calculatePayslip(
      base({
        taxSlabs: [],
        components: [{ componentId: "hra", name: "House rent", kind: "ADDITION", calcType: "FIXED", value: "4000", isTaxable: true, affectsOvertime: true, sortOrder: 1 }],
        attendance: { absent: 0, halfDays: 0, late: 0, unpaidLeave: 0, overtimeHours: 10 },
      }),
    );
    // (100,000 + 4,000) / (26 × 8) × 1.5 × 10 = 7,500
    expect(p.lines.find((l) => l.role === "overtime")?.amount.toFixed(2)).toBe("7500.00");
  });

  it("deducts provident fund, percent-of-gross deductions, and loans from what is left", () => {
    const p = calculatePayslip(
      base({
        components: [{ componentId: "eobi", name: "EOBI", kind: "DEDUCTION", calcType: "PERCENT_OF_GROSS", value: "1", isTaxable: false, affectsOvertime: false, sortOrder: 1 }],
        taxSlabs: [],
        pfPercent: "8",
        loans: [{ loanId: "L1", installment: "5000", balance: "3000" }],
      }),
    );
    expect(p.lines.find((l) => l.role === "pf")?.amount.toFixed(2)).toBe("8000.00");
    expect(p.lines.find((l) => l.componentId === "eobi")?.amount.toFixed(2)).toBe("1000.00");
    expect(p.lines.find((l) => l.role === "loan")?.amount.toFixed(2)).toBe("3000.00");
    expect(p.netPay.toFixed(2)).toBe("88000.00");
  });

  it("never lets a loan drive pay below zero", () => {
    const p = calculatePayslip(base({ basic: "10000", components: [], taxSlabs: [], attendance: { absent: 20, halfDays: 0, late: 0, unpaidLeave: 0, overtimeHours: 0 }, loans: [{ loanId: "L1", installment: "5000", balance: "50000" }] }));
    expect(p.netPay.isNegative()).toBe(false);
    expect(p.lines.find((l) => l.role === "loan")?.amount.toFixed(2)).toBe("2307.69");
  });

  it("converts the monthly working days for other frequencies", () => {
    expect(workingDaysFor("MONTHLY", 26).toFixed(2)).toBe("26.00");
    expect(workingDaysFor("WEEKLY", 26).toFixed(2)).toBe("6.00");
  });
});

describe("payroll posting", () => {
  const acc = { expense: "EXP", payable: "PAY", tax: "TAX", pf: "PF", loan: "LOAN" };
  type L = ReturnType<typeof buildPayrollLines>;
  const dr = (l: L, a: string) => l.filter((x) => x.accountId === a && x.debit).reduce((s, x) => s.plus(D(x.debit!)), D(0)).toFixed(2);
  const cr = (l: L, a: string) => l.filter((x) => x.accountId === a && x.credit).reduce((s, x) => s.plus(D(x.credit!)), D(0)).toFixed(2);

  it("balances and hits expense, allowances, tax, PF, loan and payable per employee", () => {
    const p = calculatePayslip(base({ pfPercent: "5", loans: [{ loanId: "L1", installment: "2000", balance: "10000" }] }));
    const lines = buildPayrollLines({
      memo: "Payroll Dec",
      accounts: acc,
      slips: [{ employeeId: "E1", netPay: p.netPay, lines: p.lines.map((l) => ({ role: l.role, kind: l.kind, amount: l.amount, ledgerAccountId: l.componentId === "med" ? "BEN" : null })) }],
    });
    const r = prepareLines(lines);
    expect(r.totalDebit).toBe(r.totalCredit);
    expect(dr(lines, "EXP")).toBe("145000.00"); // basic + HRA
    expect(dr(lines, "BEN")).toBe("10000.00");
    expect(cr(lines, "TAX")).toBe("9250.00");
    expect(cr(lines, "PF")).toBe("5000.00");
    expect(cr(lines, "LOAN")).toBe("2000.00");
    expect(cr(lines, "PAY")).toBe(p.netPay.toFixed(2));
    expect(lines.every((l) => l.employeeId === "E1")).toBe(true);
  });

  it("unpaid days reduce salaries expense rather than creating a liability", () => {
    const p = calculatePayslip(base({ components: [], taxSlabs: [], attendance: { absent: 13, halfDays: 0, late: 0, unpaidLeave: 0, overtimeHours: 0 } }));
    const lines = buildPayrollLines({ memo: "x", accounts: acc, slips: [{ employeeId: "E1", netPay: p.netPay, lines: p.lines }] });
    const r = prepareLines(lines);
    expect(r.totalDebit).toBe(r.totalCredit);
    expect(dr(lines, "EXP")).toBe("50000.00");
    expect(cr(lines, "PAY")).toBe("50000.00");
  });

  it("salary payment and loan disbursement balance", () => {
    for (const l of [buildSalaryPaymentLines({ employeeId: "E1", amount: "145750", payable: "PAY", bank: "BANK", memo: "x" }), buildLoanDisbursementLines({ employeeId: "E1", amount: "50000", loanAccount: "LOAN", bank: "BANK", memo: "x" })]) {
      const r = prepareLines(l);
      expect(r.totalDebit).toBe(r.totalCredit);
    }
  });
});
