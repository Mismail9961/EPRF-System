import { D, type Decimal, type Numericish, toDbString, toLedger } from "@/lib/money";
import type { LineRole } from "@/lib/payroll";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Payroll posting (PLAN.md §5, D36). Pure.
 *
 *   Dr Salaries Expense (basic), Dr each allowance's account
 *   Cr Salaries Expense (unpaid days), Cr Tax / PF / Loan / deduction accounts
 *   Cr Salaries Payable (net pay)
 *
 * Every line carries the employee, so each person's pay can be traced in the ledger.
 */
export interface PostingSlip {
  employeeId: string;
  /** Job the employee worked on this period: the pay cost is charged to it. */
  jobId?: string | null;
  netPay: Numericish;
  lines: { role: LineRole; kind: "ADDITION" | "DEDUCTION"; amount: Numericish; ledgerAccountId?: string | null }[];
}

export interface PayrollAccounts {
  expense: string;
  payable: string;
  tax: string;
  pf: string;
  loan: string;
}

export function buildPayrollLines(input: { memo: string; slips: PostingSlip[]; accounts: PayrollAccounts }): JournalLineInput[] {
  const { accounts: acc } = input;
  // Key: account|employee|job → signed amount (debit positive).
  const sums = new Map<string, Decimal>();
  const add = (accountId: string, employeeId: string, signed: Decimal, jobId = "") => {
    const k = `${accountId}|${employeeId}|${jobId}`;
    sums.set(k, (sums.get(k) ?? D(0)).plus(signed));
  };
  for (const slip of input.slips) {
    for (const l of slip.lines) {
      const amount = toLedger(l.amount);
      if (amount.isZero()) continue;
      // The account fixed on the line when it was calculated wins; otherwise the role decides.
      const account = l.ledgerAccountId ?? (l.role === "tax" ? acc.tax : l.role === "pf" ? acc.pf : l.role === "loan" ? acc.loan : acc.expense);
      add(account, slip.employeeId, l.kind === "ADDITION" ? amount : amount.negated(), slip.jobId ?? "");
    }
    add(acc.payable, slip.employeeId, toLedger(slip.netPay).negated());
  }
  const out: JournalLineInput[] = [];
  for (const [k, v] of sums) {
    if (v.isZero()) continue;
    const [accountId, employeeId, jobId] = k.split("|") as [string, string, string];
    out.push({ accountId, employeeId, jobId: jobId || null, ...(v.isPositive() ? { debit: toDbString(v) } : { credit: toDbString(v.abs()) }), description: input.memo });
  }
  return out;
}

/** Paying a payslip: Dr Salaries Payable / Cr Bank. */
export function buildSalaryPaymentLines(args: { employeeId: string; amount: Numericish; payable: string; bank: string; memo: string }): JournalLineInput[] {
  const v = toDbString(toLedger(args.amount));
  return [
    { accountId: args.payable, employeeId: args.employeeId, debit: v, description: args.memo },
    { accountId: args.bank, employeeId: args.employeeId, credit: v, description: args.memo },
  ];
}

/** Lending to an employee: Dr Employee Loans / Cr Bank. */
export function buildLoanDisbursementLines(args: { employeeId: string; amount: Numericish; loanAccount: string; bank: string; memo: string }): JournalLineInput[] {
  const v = toDbString(toLedger(args.amount));
  return [
    { accountId: args.loanAccount, employeeId: args.employeeId, debit: v, description: args.memo },
    { accountId: args.bank, employeeId: args.employeeId, credit: v, description: args.memo },
  ];
}
