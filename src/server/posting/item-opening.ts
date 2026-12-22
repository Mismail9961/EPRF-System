import { type Decimal, toDbString } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/** Opening stock: Dr Inventory / Cr Opening Balance Equity, at the costed value. */
export function buildItemOpeningLines(args: { value: Decimal; inventoryAccountId: string; openingEquityId: string; itemName: string }): JournalLineInput[] {
  const amount = toDbString(args.value);
  return [
    { accountId: args.inventoryAccountId, debit: amount, description: `Opening stock: ${args.itemName}` },
    { accountId: args.openingEquityId, credit: amount, description: `Opening stock: ${args.itemName}` },
  ];
}
