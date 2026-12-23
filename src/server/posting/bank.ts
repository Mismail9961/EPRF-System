import { D, type Decimal, type Numericish, toDbString, toLedger } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Payment and transfer posting (PLAN.md §5, D9, D12). Pure.
 *
 *   Receive   Dr Bank, Dr WHT Receivable            Cr AR (or AP for a supplier refund)
 *   Pay       Dr AP (or AR for a customer refund)   Cr Bank, Cr WHT Payable
 *
 * Amounts are in the payment's currency. Each allocation clears its document at
 * the document's own rate; the bank moves at the payment's rate, and any
 * difference is realised exchange gain or loss.
 */

export interface AllocationPosting {
  /** AR for sales documents, AP for purchase documents. */
  controlAccountId: string;
  /** In the payment (= document) currency. */
  amount: Numericish;
  /** The document's exchange rate to base. */
  rate: Numericish;
  memo?: string;
}

export interface PaymentPostingInput {
  direction: "RECEIVE" | "PAY";
  partyId: string;
  number: string;
  /** Money that went through the bank, in payment currency. */
  amount: Numericish;
  /** Tax withheld by the payer, in payment currency. */
  withholding?: Numericish;
  withholdingTaxRateId?: string | null;
  rate: Numericish;
  allocations: AllocationPosting[];
  accounts: {
    bank: string;
    /** WHT Receivable on receipts, WHT Payable on payments. */
    withholding: string;
    /** Where an unallocated remainder sits: AR on receipts, AP on payments. */
    unappliedControl: string;
    exchange: string;
  };
}

const base = (v: Numericish, rate: Numericish): Decimal => toLedger(D(v).times(D(rate)));

export function buildPaymentLines(input: PaymentPostingInput): JournalLineInput[] {
  const memo = input.number;
  const party = input.partyId;
  const gross = D(input.amount).plus(D(input.withholding ?? 0));
  const allocated = input.allocations.reduce((a, x) => a.plus(D(x.amount)), D(0));
  const unapplied = gross.minus(allocated);
  if (unapplied.isNegative()) throw new RangeError("Allocations exceed the payment.");

  // Money side: bank and withholding, at the payment's rate.
  const bank = base(input.amount, input.rate);
  const wht = base(input.withholding ?? 0, input.rate);
  // Party side: each allocation at its document's rate, the rest at the payment's.
  const control = new Map<string, Decimal>();
  for (const a of input.allocations) control.set(a.controlAccountId, (control.get(a.controlAccountId) ?? D(0)).plus(base(a.amount, a.rate)));
  if (!unapplied.isZero()) control.set(input.accounts.unappliedControl, (control.get(input.accounts.unappliedControl) ?? D(0)).plus(base(unapplied, input.rate)));

  const moneySide = bank.plus(wht);
  const partySide = [...control.values()].reduce((a, v) => a.plus(v), D(0));
  // Receive: money in > AR cleared is a gain. Pay: money out > AP cleared is a loss.
  const diff = input.direction === "RECEIVE" ? moneySide.minus(partySide) : partySide.minus(moneySide);

  const lines: JournalLineInput[] = [];
  const side = (debitSide: boolean, accountId: string, amount: Decimal, extra: Partial<JournalLineInput> = {}) => {
    if (amount.isZero()) return;
    // A negative amount flips to the other side rather than writing a negative.
    const asDebit = amount.isNegative() ? !debitSide : debitSide;
    const value = toDbString(amount.abs());
    lines.push({ accountId, ...(asDebit ? { debit: value } : { credit: value }), description: memo, ...extra });
  };

  const receive = input.direction === "RECEIVE";
  side(receive, input.accounts.bank, bank);
  side(receive, input.accounts.withholding, wht, { partyId: party, taxRateId: input.withholdingTaxRateId ?? undefined });
  for (const [accountId, amount] of control) side(!receive, accountId, amount, { partyId: party });
  // Gain is a credit, loss a debit, in either direction.
  side(false, input.accounts.exchange, diff, { description: `${memo} exchange difference` });
  return lines;
}

export interface TransferPostingInput {
  number: string;
  fromLedgerAccountId: string;
  toLedgerAccountId: string;
  /** Arrives in the destination account. */
  amount: Numericish;
  /** Charged by the bank on top, from the source account. */
  fee?: Numericish;
  feeAccountId?: string | null;
}

/** Transfer: Dr destination / Cr source; a fee is Dr bank charges / Cr source. */
export function buildTransferLines(input: TransferPostingInput): JournalLineInput[] {
  const amount = toLedger(input.amount);
  const fee = toLedger(input.fee ?? 0);
  if (!fee.isZero() && !input.feeAccountId) throw new RangeError("A fee needs an expense account.");
  const lines: JournalLineInput[] = [
    { accountId: input.toLedgerAccountId, debit: toDbString(amount), description: input.number },
    { accountId: input.fromLedgerAccountId, credit: toDbString(amount.plus(fee)), description: input.number },
  ];
  if (!fee.isZero() && input.feeAccountId) lines.push({ accountId: input.feeAccountId, debit: toDbString(fee), description: `${input.number} bank charges` });
  return lines;
}

/** Opening balance of a new bank account: Dr bank / Cr Opening Balance Equity (overdrawn: the reverse). */
export function buildBankOpeningLines(args: { bankLedgerAccountId: string; equityAccountId: string; amount: Numericish; memo: string }): JournalLineInput[] {
  const amount = toLedger(args.amount);
  if (amount.isZero()) return [];
  const value = toDbString(amount.abs());
  const overdrawn = amount.isNegative();
  return [
    { accountId: args.bankLedgerAccountId, ...(overdrawn ? { credit: value } : { debit: value }), description: args.memo },
    { accountId: args.equityAccountId, ...(overdrawn ? { debit: value } : { credit: value }), description: args.memo },
  ];
}
