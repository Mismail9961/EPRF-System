import { D, type Decimal, type Numericish, min, toMoney } from "@/lib/money";

/**
 * Spread a payment across open documents in the order given (callers pass them
 * oldest due first). Each document takes what it has open until the money runs
 * out; whatever is left is unapplied.
 */
export function allocateOldestFirst<T extends { id: string; open: Numericish }>(total: Numericish, docs: readonly T[]): { amounts: Map<string, Decimal>; unapplied: Decimal } {
  let left = toMoney(D(total));
  const amounts = new Map<string, Decimal>();
  for (const d of docs) {
    if (!left.greaterThan(0)) break;
    const take = min(left, toMoney(D(d.open)));
    if (take.greaterThan(0)) {
      amounts.set(d.id, take);
      left = left.minus(take);
    }
  }
  return { amounts, unapplied: left.greaterThan(0) ? left : D(0) };
}
