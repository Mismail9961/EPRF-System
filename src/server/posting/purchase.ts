import { D, type Decimal, type Numericish, toDbString, toLedger } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Purchase posting rules (PLAN.md §5, D24). Pure: base-currency amounts in,
 * balanced lines out. The service converts document amounts to base currency
 * before calling, because a bill line can split between stock (valued by the
 * costing engine, already in base) and Goods Received Not Invoiced.
 *
 *   Bill / Arrears bill   Dr cost accounts, Dr Input Tax      Cr AP
 *   Advance bill          Dr Supplier Advances                Cr AP
 *   Refund bill           Dr AP                               Cr cost accounts, Cr Input Tax
 *   GRN                   Dr Inventory                        Cr GRNI
 *   Return GRN            Dr GRNI                             Cr Inventory
 */

export type PurchasePostingType =
  | "BILL"
  | "ARREARS_BILL"
  | "ADVANCE_BILL"
  | "REFUND_BILL"
  | "GOODS_RECEIVED_NOTE"
  | "RETURN_GOODS_RECEIVED_NOTE";

export interface CostCharge {
  /** Inventory, GRNI, an expense or asset account, or rounding. */
  accountId: string;
  /** Base currency. */
  amount: Numericish;
  /** Job this cost belongs to; costs for different jobs stay separate. */
  jobId?: string | null;
}

export interface InputTaxLine {
  taxRateId: string;
  accountId: string;
  /** Base currency. */
  amount: Numericish;
}

export interface StockPair {
  debitAccountId: string;
  creditAccountId: string;
  /** Base currency, from the costing engine. */
  value: Numericish;
  jobId?: string | null;
}

export interface PurchasePostingInput {
  type: PurchasePostingType;
  partyId: string;
  number: string;
  charges?: CostCharge[];
  tax?: InputTaxLine[];
  /** GRN and Return GRN: stock against GRNI. */
  stock?: StockPair[];
  accounts: { payable: string; supplierAdvances: string };
}

function grouped<T extends { key: string; amount: Decimal }>(rows: T[]): T[] {
  const map = new Map<string, T>();
  for (const r of rows) {
    const hit = map.get(r.key);
    if (hit) hit.amount = hit.amount.plus(r.amount);
    else map.set(r.key, { ...r });
  }
  return [...map.values()].filter((r) => !r.amount.isZero());
}

export function buildPurchaseLines(input: PurchasePostingInput): JournalLineInput[] {
  const memo = input.number;
  const lines: JournalLineInput[] = [];

  const charges = grouped(
    (input.charges ?? []).map((c) => {
      const accountId = input.type === "ADVANCE_BILL" ? input.accounts.supplierAdvances : c.accountId;
      const jobId = c.jobId ?? null;
      return { key: `${accountId}:${jobId ?? ""}`, accountId, jobId, amount: toLedger(c.amount) };
    }),
  );
  const tax = grouped(
    (input.tax ?? []).map((t) => ({ key: `${t.accountId}:${t.taxRateId}`, accountId: t.accountId, taxRateId: t.taxRateId, amount: toLedger(t.amount) })),
  );
  const payable = toLedger([...charges, ...tax].reduce((a, r) => a.plus(r.amount), D(0)));

  if (input.type === "BILL" || input.type === "ARREARS_BILL" || input.type === "ADVANCE_BILL") {
    for (const c of charges) {
      // A negative charge (a rounding credit) is written on the other side.
      lines.push(c.amount.isNegative() ? { accountId: c.accountId, credit: toDbString(c.amount.abs()), description: memo, jobId: c.jobId } : { accountId: c.accountId, debit: toDbString(c.amount), description: memo, jobId: c.jobId });
    }
    for (const t of tax) lines.push({ accountId: t.accountId, debit: toDbString(t.amount), taxRateId: t.taxRateId, description: memo });
    if (!payable.isZero()) lines.push({ accountId: input.accounts.payable, credit: toDbString(payable), partyId: input.partyId, description: memo });
  } else if (input.type === "REFUND_BILL") {
    if (!payable.isZero()) lines.push({ accountId: input.accounts.payable, debit: toDbString(payable), partyId: input.partyId, description: memo });
    for (const c of charges) {
      lines.push(c.amount.isNegative() ? { accountId: c.accountId, debit: toDbString(c.amount.abs()), description: memo, jobId: c.jobId } : { accountId: c.accountId, credit: toDbString(c.amount), description: memo, jobId: c.jobId });
    }
    for (const t of tax) lines.push({ accountId: t.accountId, credit: toDbString(t.amount), taxRateId: t.taxRateId, description: memo });
  }

  const stock = grouped(
    (input.stock ?? []).map((s) => ({ key: `${s.debitAccountId}:${s.creditAccountId}:${s.jobId ?? ""}`, jobId: s.jobId ?? null, debitAccountId: s.debitAccountId, creditAccountId: s.creditAccountId, amount: toLedger(s.value) })),
  );
  for (const s of stock) {
    const amount = toDbString(s.amount);
    const note = input.type === "RETURN_GOODS_RECEIVED_NOTE" ? "stock returned" : "stock received";
    lines.push({ accountId: s.debitAccountId, debit: amount, description: `${memo} ${note}`, jobId: s.jobId }, { accountId: s.creditAccountId, credit: amount, description: `${memo} ${note}`, jobId: s.jobId });
  }
  return lines;
}

/**
 * Applying a supplier advance to a bill (D6 mirrored): the bill is settled
 * from what was paid in advance.
 */
export function buildSupplierAdvanceApplicationLines(args: { amount: Numericish; rate?: Numericish; partyId: string; supplierAdvances: string; payable: string; memo: string }): JournalLineInput[] {
  const amount = toDbString(toLedger(D(args.amount).times(D(args.rate ?? 1))));
  return [
    { accountId: args.payable, debit: amount, partyId: args.partyId, description: args.memo },
    { accountId: args.supplierAdvances, credit: amount, partyId: args.partyId, description: args.memo },
  ];
}
