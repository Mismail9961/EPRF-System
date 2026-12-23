import { D, type Numericish, toDbString, toLedger } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Expense posting (PLAN.md §5): Dr Expense, Dr Input Tax / Cr Bank or Cash.
 * Pure: base-currency amounts in, balanced lines out.
 */
export interface ExpensePostingInput {
  number: string;
  expenseAccountId: string;
  bankLedgerAccountId: string;
  /** Before tax. */
  amount: Numericish;
  tax?: { taxRateId: string; accountId: string; amount: Numericish } | null;
  partyId?: string | null;
  description?: string | null;
  jobId?: string | null;
}

export function buildExpenseLines(input: ExpensePostingInput): JournalLineInput[] {
  const memo = input.description ? `${input.number}: ${input.description}` : input.number;
  const amount = toLedger(input.amount);
  const tax = input.tax ? toLedger(input.tax.amount) : D(0);
  const total = amount.plus(tax);
  const party = input.partyId ?? undefined;
  const lines: JournalLineInput[] = [{ accountId: input.expenseAccountId, debit: toDbString(amount), partyId: party, description: memo, jobId: input.jobId }];
  if (input.tax && !tax.isZero()) lines.push({ accountId: input.tax.accountId, debit: toDbString(tax), taxRateId: input.tax.taxRateId, partyId: party, description: memo });
  lines.push({ accountId: input.bankLedgerAccountId, credit: toDbString(total), partyId: party, description: memo });
  return lines;
}
