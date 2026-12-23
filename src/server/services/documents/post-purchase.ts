import "server-only";

import type { JournalSource, Prisma } from "@/generated/prisma/client";
import type { DocTypeConfig } from "@/lib/documents/config";
import { D, min, toCost, toDbString, toLedger } from "@/lib/money";
import { type CostCharge, type InputTaxLine, type PurchasePostingType, type StockPair, buildPurchaseLines } from "@/server/posting/purchase";
import { recordMovement } from "@/server/services/inventory";
import { postJournal, systemAccountIds } from "@/server/services/ledger";
import type { TenantContext } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

/** The document as `approveInTx` loads it: lines with item, tax rate and source links. */
export interface PurchaseDocForPosting {
  id: string;
  type: string;
  number: string;
  date: Date;
  partyId: string;
  warehouseId: string | null;
  exchangeRate: { toString(): string };
  party: { name: string };
  lines: {
    id: string;
    lineNo: number;
    quantity: { toString(): string };
    lineTotal: { toString(): string };
    taxAmount: { toString(): string };
    warehouseId: string | null;
    ledgerAccountId: string | null;
    jobId: string | null;
    item: { id: string; type: string; expenseAccountId: string | null; inventoryAccountId: string | null } | null;
    taxRate: { id: string; inputAccountId: string | null } | null;
    linksTo: { fromLineId: string | null; fromLine: { unitCost: { toString(): string } } | null; fromDocument: { type: string } }[];
  }[];
}

/**
 * Move the stock and post the journal for an approved purchase document.
 * Returns the journal entry id, or null when nothing needed posting.
 */
export async function postPurchase(tx: Tx, ctx: TenantContext, doc: PurchaseDocForPosting, cfg: DocTypeConfig): Promise<string | null> {
  const acc = await systemAccountIds(tx, ctx.organizationId, [
    "ACCOUNTS_PAYABLE", "SUPPLIER_ADVANCES", "INPUT_TAX", "INVENTORY", "GOODS_RECEIVED_NOT_INVOICED", "COST_OF_GOODS_SOLD", "ROUNDING",
  ]);
  const rate = D(doc.exchangeRate.toString());
  const GRNI = acc.GOODS_RECEIVED_NOT_INVOICED;
  const charges: CostCharge[] = [];
  const stock: StockPair[] = [];
  const tax: InputTaxLine[] = [];

  for (const line of doc.lines) {
    const qty = D(line.quantity.toString());
    const net = D(line.lineTotal.toString()).minus(D(line.taxAmount.toString()));
    const lineBase = toLedger(net.times(rate));
    const item = line.item;
    const stocked = item?.type === "INVENTORY";
    const inventoryAccount = item?.inventoryAccountId ?? acc.INVENTORY;
    const costAccount = line.ledgerAccountId ?? item?.expenseAccountId ?? acc.COST_OF_GOODS_SOLD;
    const warehouseId = line.warehouseId ?? doc.warehouseId;
    const unitCost = qty.isZero() ? D(0) : toCost(net.times(rate).dividedBy(qty));

    if (doc.type === "GOODS_RECEIVED_NOTE" && stocked && warehouseId) {
      const moved = await recordMovement(tx, ctx, { itemId: item.id, warehouseId, date: doc.date, type: "PURCHASE", direction: "in", quantity: qty, unitCost, sourceType: doc.type, sourceId: doc.id, sourceLineId: line.id, note: doc.number });
      await tx.documentLine.update({ where: { id: line.id }, data: { unitCost: moved.unitCost.toFixed(6) } });
      stock.push({ debitAccountId: inventoryAccount, creditAccountId: GRNI, value: moved.value, jobId: line.jobId });
      continue;
    }
    if (doc.type === "RETURN_GOODS_RECEIVED_NOTE" && stocked && warehouseId) {
      const moved = await recordMovement(tx, ctx, { itemId: item.id, warehouseId, date: doc.date, type: "RETURN_OUT", direction: "out", quantity: qty, sourceType: doc.type, sourceId: doc.id, sourceLineId: line.id, note: doc.number });
      await tx.documentLine.update({ where: { id: line.id }, data: { unitCost: moved.unitCost.toFixed(6) } });
      stock.push({ debitAccountId: GRNI, creditAccountId: inventoryAccount, value: moved.value, jobId: line.jobId });
      continue;
    }

    if (doc.type === "BILL" && stocked && warehouseId) {
      // Received on a GRN already: the bill only clears GRNI. Straight from an
      // order: receive what the order has not. Otherwise: receive it all now.
      const src = line.linksTo[0];
      let stockQty = qty;
      if (src?.fromDocument.type === "GOODS_RECEIVED_NOTE") stockQty = D(0);
      else if (src?.fromDocument.type === "PURCHASE_ORDER" && src.fromLineId) {
        const order = await tx.documentLine.findUnique({ where: { id: src.fromLineId } });
        if (order) stockQty = min(qty, D(order.quantity).minus(D(order.qtyDelivered))).clamp(0, qty);
      }
      if (stockQty.greaterThan(0)) {
        const moved = await recordMovement(tx, ctx, { itemId: item.id, warehouseId, date: doc.date, type: "PURCHASE", direction: "in", quantity: stockQty, unitCost, sourceType: doc.type, sourceId: doc.id, sourceLineId: line.id, note: doc.number });
        await tx.documentLine.update({ where: { id: line.id }, data: { unitCost: moved.unitCost.toFixed(6), qtyDelivered: toDbString(stockQty) } });
        charges.push({ accountId: inventoryAccount, amount: moved.value, jobId: line.jobId });
        // What the costing engine did not value: rounding on a full receipt,
        // the already-received part (GRNI) on a partial one.
        const rest = lineBase.minus(toLedger(moved.value));
        if (!rest.isZero()) charges.push({ accountId: stockQty.equals(qty) ? acc.ROUNDING : GRNI, amount: rest, jobId: line.jobId });
      } else {
        charges.push({ accountId: GRNI, amount: lineBase, jobId: line.jobId });
      }
    } else if (doc.type === "REFUND_BILL" && stocked) {
      // Goods go back on a return GRN, which debits GRNI; the debit note credits it.
      charges.push({ accountId: GRNI, amount: lineBase, jobId: line.jobId });
    } else {
      charges.push({ accountId: costAccount, amount: lineBase, jobId: line.jobId });
    }

    if (cfg.tax && line.taxRate && !D(line.taxAmount.toString()).isZero()) {
      tax.push({ taxRateId: line.taxRate.id, accountId: line.taxRate.inputAccountId ?? acc.INPUT_TAX, amount: toLedger(D(line.taxAmount.toString()).times(rate)) });
    }
  }

  const lines = buildPurchaseLines({
    type: doc.type as PurchasePostingType,
    partyId: doc.partyId,
    number: doc.number,
    charges,
    tax,
    stock,
    accounts: { payable: acc.ACCOUNTS_PAYABLE, supplierAdvances: acc.SUPPLIER_ADVANCES },
  });
  if (lines.length === 0) return null;
  const posted = await postJournal(tx, ctx, {
    date: doc.date,
    source: doc.type as JournalSource,
    sourceType: doc.type,
    sourceId: doc.id,
    memo: `${cfg.one} ${doc.number}: ${doc.party.name}`,
    lines: lines.map((l) => (l.partyId ? l : { ...l, partyId: doc.partyId })),
  });
  return posted.id;
}
