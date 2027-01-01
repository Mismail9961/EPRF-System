/**
 * The tax rate a converted line starts with (PLAN.md §7).
 *
 * A source that carries tax (an order, an invoice) passes on its own line's
 * rate. One that does not (a goods received note, a delivery note) has no
 * rate to give, so the rate comes from the order it was made from, and only
 * failing that from the item. Without this, a bill made from a goods received
 * note dropped the purchase order's tax.
 */
export function carriedTaxRateId(args: {
  sourceCarriesTax: boolean;
  source: { taxRateId: string | null };
  upstream: { taxRateId: string | null } | null | undefined;
  itemTax: string | null | undefined;
}): string {
  if (args.sourceCarriesTax) return args.source.taxRateId ?? "";
  if (args.upstream) return args.upstream.taxRateId ?? "";
  return args.itemTax ?? "";
}
