import { D, isZero, sub, toDbString } from "@/lib/money";
import type { JournalLineInput } from "@/server/services/ledger";

/**
 * Opening balances → journal lines. Each account nets to one side; whatever
 * debits and credits do not agree on goes to Opening Balance Equity.
 */
export function buildOpeningLines(
  input: readonly { accountId: string; debit: string; credit: string }[],
  openingEquityId: string,
): JournalLineInput[] {
  const clean = (v: string) => v.replace(/,/g, "").trim() || "0";
  const lines: JournalLineInput[] = [];
  let debits = D(0);
  let credits = D(0);

  for (const l of input) {
    const net = sub(clean(l.debit), clean(l.credit));
    if (isZero(net)) continue;
    if (net.isNegative()) {
      lines.push({ accountId: l.accountId, credit: toDbString(net.negated()), description: "Opening balance" });
      credits = credits.plus(net.negated());
    } else {
      lines.push({ accountId: l.accountId, debit: toDbString(net), description: "Opening balance" });
      debits = debits.plus(net);
    }
  }

  const difference = debits.minus(credits);
  if (!isZero(difference)) {
    lines.push(
      difference.isNegative()
        ? { accountId: openingEquityId, debit: toDbString(difference.negated()), description: "Opening balance difference" }
        : { accountId: openingEquityId, credit: toDbString(difference), description: "Opening balance difference" },
    );
  }
  return lines;
}
