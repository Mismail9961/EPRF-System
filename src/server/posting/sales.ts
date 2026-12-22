import { D, type Decimal, type Numericish, toDbString, toLedger } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Sales posting rules (PLAN.md §5). Pure: amounts in, balanced lines out.
 * Document amounts are in the document's currency; `rate` converts them to
 * base currency. The receivable is the sum of the converted other side, so
 * conversion rounding can never unbalance an entry.
 */

export interface RevenueLine {
  /** Income account for invoices; ignored for refunds (they go to Sales Returns). */
  accountId: string;
  /** Line amount after discount, before tax. */
  amount: Numericish;
}

export interface TaxLine {
  taxRateId: string;
  accountId: string;
  amount: Numericish;
}

export interface CostLine {
  cogsAccountId: string;
  inventoryAccountId: string;
  /** Base-currency value of the stock movement (already in base: it comes from costing). */
  value: Numericish;
  description?: string;
}

export interface SalesPostingInput {
  type: "INVOICE" | "ARREARS_INVOICE" | "ADVANCE_INVOICE" | "REFUND_INVOICE" | "DELIVERY_NOTE" | "RETURN_DELIVERY_NOTE";
  partyId: string;
  number: string;
  rate?: Numericish;
  revenue?: RevenueLine[];
  tax?: TaxLine[];
  cost?: CostLine[];
  accounts: { receivable: string; salesReturns: string; customerAdvances: string };
}

const base = (v: Numericish, rate: Numericish) => toLedger(D(v).times(D(rate)));

/** Merge amounts that land on the same account (and tax rate), dropping zeros. */
function grouped<T extends { key: string }>(rows: (T & { amount: Decimal })[]): (T & { amount: Decimal })[] {
  const map = new Map<string, T & { amount: Decimal }>();
  for (const r of rows) {
    const hit = map.get(r.key);
    if (hit) hit.amount = hit.amount.plus(r.amount);
    else map.set(r.key, { ...r });
  }
  return [...map.values()].filter((r) => !r.amount.isZero());
}

export function buildSalesLines(input: SalesPostingInput): JournalLineInput[] {
  const rate = input.rate ?? 1;
  const memo = input.number;
  const lines: JournalLineInput[] = [];

  // Customer side: revenue and tax, converted, grouped by account.
  const revenue = grouped(
    (input.revenue ?? []).map((r) => ({
      key: input.type === "REFUND_INVOICE" ? input.accounts.salesReturns : input.type === "ADVANCE_INVOICE" ? input.accounts.customerAdvances : r.accountId,
      accountId: input.type === "REFUND_INVOICE" ? input.accounts.salesReturns : input.type === "ADVANCE_INVOICE" ? input.accounts.customerAdvances : r.accountId,
      amount: base(r.amount, rate),
    })),
  );
  const tax = grouped((input.tax ?? []).map((t) => ({ key: `${t.accountId}:${t.taxRateId}`, accountId: t.accountId, taxRateId: t.taxRateId, amount: base(t.amount, rate) })));
  const receivable = toLedger([...revenue, ...tax].reduce((a, r) => a.plus(r.amount), D(0)));

  if (input.type === "INVOICE" || input.type === "ARREARS_INVOICE" || input.type === "ADVANCE_INVOICE") {
    if (!receivable.isZero()) lines.push({ accountId: input.accounts.receivable, debit: toDbString(receivable), partyId: input.partyId, description: memo });
    for (const r of revenue) lines.push({ accountId: r.accountId, credit: toDbString(r.amount), description: memo });
    for (const t of tax) lines.push({ accountId: t.accountId, credit: toDbString(t.amount), taxRateId: t.taxRateId, description: memo });
  } else if (input.type === "REFUND_INVOICE") {
    for (const r of revenue) lines.push({ accountId: r.accountId, debit: toDbString(r.amount), description: memo });
    for (const t of tax) lines.push({ accountId: t.accountId, debit: toDbString(t.amount), taxRateId: t.taxRateId, description: memo });
    if (!receivable.isZero()) lines.push({ accountId: input.accounts.receivable, credit: toDbString(receivable), partyId: input.partyId, description: memo });
  }

  // Stock side: cost of sales out (invoices, delivery notes) or back in (returns).
  const cost = grouped((input.cost ?? []).map((c) => ({ key: `${c.cogsAccountId}:${c.inventoryAccountId}`, cogsAccountId: c.cogsAccountId, inventoryAccountId: c.inventoryAccountId, amount: toLedger(c.value) })));
  const inbound = input.type === "RETURN_DELIVERY_NOTE";
  for (const c of cost) {
    const amount = toDbString(c.amount);
    lines.push(
      inbound
        ? { accountId: c.inventoryAccountId, debit: amount, description: `${memo} stock returned` }
        : { accountId: c.cogsAccountId, debit: amount, description: `${memo} cost of sales` },
      inbound
        ? { accountId: c.cogsAccountId, credit: amount, description: `${memo} stock returned` }
        : { accountId: c.inventoryAccountId, credit: amount, description: `${memo} cost of sales` },
    );
  }
  return lines;
}

/**
 * Applying an advance to an invoice (D6): the advance stops being owed back
 * to the customer and settles part of the invoice.
 */
export function buildAdvanceApplicationLines(args: { amount: Numericish; rate?: Numericish; partyId: string; customerAdvances: string; receivable: string; memo: string }): JournalLineInput[] {
  const amount = toDbString(base(args.amount, args.rate ?? 1));
  return [
    { accountId: args.customerAdvances, debit: amount, partyId: args.partyId, description: args.memo },
    { accountId: args.receivable, credit: amount, partyId: args.partyId, description: args.memo },
  ];
}
