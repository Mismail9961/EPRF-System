import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { DocTypeConfig } from "@/lib/documents/config";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { D, calculateDocumentTotals, calculateLine, toDbString } from "@/lib/money";
import { decimalString } from "@/lib/validations/common";
import type { DocumentLineInput } from "@/lib/validations/documents";
import type { TenantContext } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

export interface PricedLine {
  lineNo: number;
  fromLineId: string | null;
  itemId: string | null;
  /** Account for a line with no item (purchases: required; sales: optional). */
  ledgerAccountId: string | null;
  description: string;
  quantity: string;
  unitId: string | null;
  rate: string;
  discountType: "PERCENT" | "AMOUNT";
  discountValue: string;
  discountAmount: string;
  taxRateId: string | null;
  taxAmount: string;
  lineTotal: string;
  /** FBR details typed on a line with no item. */
  hsCode: string | null;
  fbrUom: string | null;
  fbrSaleType: string | null;
}

/**
 * Resolve and price the lines exactly as the form does (one implementation in
 * money.ts), so the stored totals always match what the user saw.
 */
export async function priceLines(tx: Tx, ctx: TenantContext, cfg: DocTypeConfig, input: DocumentLineInput[]) {
  const itemIds = [...new Set(input.map((l) => l.itemId).filter(Boolean))];
  const taxIds = [...new Set(input.map((l) => l.taxRateId).filter(Boolean))];
  const accountIds = [...new Set(input.filter((l) => !l.itemId).map((l) => l.accountId).filter(Boolean))];
  const [items, rates, accounts] = await Promise.all([
    tx.item.findMany({ where: { id: { in: itemIds }, organizationId: ctx.organizationId }, select: { id: true, name: true, type: true, unitId: true, isActive: true } }),
    tx.taxRate.findMany({ where: { id: { in: taxIds }, organizationId: ctx.organizationId }, select: { id: true, name: true, rate: true } }),
    tx.ledgerAccount.findMany({ where: { id: { in: accountIds }, organizationId: ctx.organizationId, isActive: true, type: { in: lineAccountTypes(cfg) } }, select: { id: true } }),
  ]);
  const accountSet = new Set(accounts.map((a) => a.id));
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const rateMap = new Map(rates.map((r) => [r.id, r]));

  const lines: PricedLine[] = input.map((l, i) => {
    const item = l.itemId ? itemMap.get(l.itemId) : undefined;
    if (l.itemId && !item) throw new NotFoundError(`Item on line ${i + 1}`);
    if (cfg.itemsOnly && !item) throw new ValidationError(`Line ${i + 1}: choose an item. ${cfg.one}s move stock, so every line needs one.`, { [`lines.${i}.itemId`]: ["Choose an item."] });
    const accountId = !item && cfg.priced ? l.accountId || null : null;
    if (accountId && !accountSet.has(accountId)) throw new ValidationError(`Line ${i + 1}: choose an active ${cfg.direction === "SALES" ? "income" : "expense or asset"} account.`, { [`lines.${i}.accountId`]: ["Choose an account."] });
    if (!item && !accountId && cfg.priced && cfg.direction === "PURCHASE") {
      throw new ValidationError(`Line ${i + 1}: choose an item or the account this cost goes to.`, { [`lines.${i}.accountId`]: ["Choose an account."] });
    }
    const tax = cfg.tax && l.taxRateId ? rateMap.get(l.taxRateId) : undefined;
    if (cfg.tax && l.taxRateId && !tax) throw new NotFoundError(`Tax rate on line ${i + 1}`);
    const rate = cfg.priced ? decimalString(l.rate) : "0";
    const discountValue = cfg.priced ? decimalString(l.discountValue) : "0";
    const amounts = calculateLine({ quantity: decimalString(l.quantity), rate, discountType: l.discountType, discountValue, taxPercent: tax ? tax.rate.toString() : 0 });
    return {
      lineNo: i + 1,
      fromLineId: l.fromLineId || null,
      itemId: item?.id ?? null,
      ledgerAccountId: accountId,
      description: l.description || item?.name || "",
      quantity: decimalString(l.quantity),
      unitId: l.unitId || item?.unitId || null,
      rate,
      discountType: l.discountType,
      discountValue,
      discountAmount: toDbString(amounts.discountAmount),
      taxRateId: tax?.id ?? null,
      taxAmount: toDbString(amounts.taxAmount),
      lineTotal: toDbString(amounts.lineTotal),
      hsCode: !item && cfg.direction === "SALES" ? l.hsCode || null : null,
      fbrUom: !item && cfg.direction === "SALES" ? l.fbrUom || null : null,
      fbrSaleType: !item && cfg.direction === "SALES" ? l.fbrSaleType || null : null,
    };
  });

  const totals = calculateDocumentTotals(
    lines.map((l) => ({ quantity: l.quantity, rate: l.rate, discountType: l.discountType, discountValue: l.discountValue, taxPercent: l.taxRateId ? rateMap.get(l.taxRateId)!.rate.toString() : 0, taxRateId: l.taxRateId })),
  );
  return {
    lines,
    totals: {
      subtotal: toDbString(totals.subtotal),
      discountTotal: toDbString(totals.discountTotal),
      taxTotal: toDbString(totals.taxTotal),
      total: toDbString(totals.total),
    },
  };
}

/** Account types a line without an item may post to. */
export const lineAccountTypes = (cfg: DocTypeConfig): ("INCOME" | "EXPENSE" | "ASSET")[] => (cfg.direction === "SALES" ? ["INCOME"] : ["EXPENSE", "ASSET"]);

/** Quantities still open on a source line for one counter. */
export const remaining = (line: { quantity: Prisma.Decimal | string; qtyDelivered: Prisma.Decimal | string; qtyInvoiced: Prisma.Decimal | string; qtyReturned: Prisma.Decimal | string }, measure: "qtyInvoiced" | "qtyDelivered" | "qtyReturned") =>
  D(line.quantity).minus(D(line[measure]));
