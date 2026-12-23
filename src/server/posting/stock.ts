import { D, type Decimal, type Numericish, toDbString, toLedger } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Stock adjustment posting (PLAN.md §5, D35). Pure.
 * A write-up (found stock, revalued up) is Dr Inventory / Cr Stock Adjustment;
 * a write-down (damage, theft, revalued down) is the reverse. Lines are summed
 * per inventory account so one journal carries the whole adjustment.
 */
export function buildAdjustmentLines(input: { number: string; lines: { inventoryAccountId: string; value: Numericish }[]; adjustmentAccountId: string }): JournalLineInput[] {
  const byAccount = new Map<string, Decimal>();
  for (const l of input.lines) byAccount.set(l.inventoryAccountId, (byAccount.get(l.inventoryAccountId) ?? D(0)).plus(toLedger(l.value)));
  const out: JournalLineInput[] = [];
  let net = D(0);
  for (const [accountId, value] of byAccount) {
    if (value.isZero()) continue;
    net = net.plus(value);
    out.push({ accountId, ...(value.isPositive() ? { debit: toDbString(value) } : { credit: toDbString(value.abs()) }), description: input.number });
  }
  if (!net.isZero()) out.push({ accountId: input.adjustmentAccountId, ...(net.isPositive() ? { credit: toDbString(net) } : { debit: toDbString(net.abs()) }), description: input.number });
  return out;
}
