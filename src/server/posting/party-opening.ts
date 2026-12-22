import { toDbString } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Customer opening balance: Dr Accounts Receivable / Cr Opening Balance Equity.
 * Supplier opening balance: Dr Opening Balance Equity / Cr Accounts Payable.
 * The sub-ledger line carries the party, so aging and statements see it.
 */
export function buildPartyOpeningLines(args: {
  kind: "CUSTOMER" | "SUPPLIER";
  amount: string;
  partyId: string;
  receivableId: string;
  payableId: string;
  openingEquityId: string;
}): JournalLineInput[] {
  const amount = toDbString(args.amount);
  return args.kind === "CUSTOMER"
    ? [
        { accountId: args.receivableId, debit: amount, partyId: args.partyId, description: "Opening balance" },
        { accountId: args.openingEquityId, credit: amount, description: "Opening balance" },
      ]
    : [
        { accountId: args.openingEquityId, debit: amount, description: "Opening balance" },
        { accountId: args.payableId, credit: amount, partyId: args.partyId, description: "Opening balance" },
      ];
}
