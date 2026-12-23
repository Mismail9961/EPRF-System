import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, type Decimal, toDbString, toQty } from "@/lib/money";
import { type AdjustmentInput, REASON_LABELS } from "@/lib/validations/inventory";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { buildAdjustmentLines } from "@/server/posting/stock";
import { recordMovement, revalueItem, reverseMovements } from "@/server/services/inventory";
import { postJournal, reverseJournal, systemAccountIds } from "@/server/services/ledger";
import { nextNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

export const ADJUSTMENT_SORTS = ["date", "number", "value"] as const;

export function adjustmentWhere(ctx: TenantContext, p: ListParams): Prisma.StockAdjustmentWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.status === "POSTED" || p.status === "VOID" ? { status: p.status } : {}),
    ...(p.extra.reason && p.extra.reason in REASON_LABELS ? { reason: p.extra.reason as keyof typeof REASON_LABELS } : {}),
    ...(p.extra.warehouse ? { warehouseId: p.extra.warehouse } : {}),
    ...(range ? { date: range } : {}),
    ...(p.q ? { OR: [{ number: { contains: p.q, mode: "insensitive" } }, { note: { contains: p.q, mode: "insensitive" } }, { lines: { some: { item: { name: { contains: p.q, mode: "insensitive" } } } } }] } : {}),
  };
}

export async function listAdjustments(ctx: TenantContext, p: ListParams<(typeof ADJUSTMENT_SORTS)[number]>) {
  const where = adjustmentWhere(ctx, p);
  const orderBy: Prisma.StockAdjustmentOrderByWithRelationInput[] = p.sort === "number" ? [{ number: p.dir }] : p.sort === "value" ? [{ totalValue: p.dir }] : [{ date: p.dir }, { createdAt: p.dir }];
  const [rows, total] = await Promise.all([
    db.stockAdjustment.findMany({ where, orderBy, ...paginate(p), include: { warehouse: { select: { name: true } }, _count: { select: { lines: true } } } }),
    db.stockAdjustment.count({ where }),
  ]);
  return { rows, total };
}

export async function getAdjustment(ctx: TenantContext, id: string) {
  const a = await db.stockAdjustment.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      warehouse: { select: { id: true, name: true } },
      lines: { orderBy: { lineNo: "asc" }, include: { item: { select: { id: true, sku: true, name: true, unit: { select: { symbol: true } } } } } },
      journalEntry: { select: { id: true, entryNo: true, reversedBy: { select: { id: true, entryNo: true } } } },
    },
  });
  if (!a) throw new NotFoundError("Stock adjustment");
  return a;
}

/**
 * Post an adjustment: every line moves stock (or revalues it) through the
 * single stock writer, then one journal carries the total change in value
 * against Stock Adjustment.
 */
export async function createAdjustment(ctx: TenantContext, input: AdjustmentInput) {
  return db.$transaction(async (tx) => {
    const date = parseDate(input.date);
    const warehouse = await tx.warehouse.findFirst({ where: { id: input.warehouseId, ...scope(ctx), isActive: true }, select: { id: true, name: true } });
    if (!warehouse) throw new ValidationError("Choose an active warehouse.", { warehouseId: ["Choose an active warehouse."] });
    const items = await tx.item.findMany({ where: { ...scope(ctx), id: { in: input.lines.map((l) => l.itemId) } }, select: { id: true, name: true, type: true, avgCost: true, inventoryAccountId: true } });
    const byId = new Map(items.map((i) => [i.id, i]));
    const acc = await systemAccountIds(tx, ctx.organizationId, ["INVENTORY", "STOCK_ADJUSTMENT"]);
    const number = await nextNumber(tx, ctx.organizationId, "STOCK_ADJUSTMENT", date);
    const adj = await tx.stockAdjustment.create({ data: { ...scope(ctx), number, date, warehouseId: warehouse.id, reason: input.reason, status: "POSTED", note: nullable(input.note) } });

    const posting: { inventoryAccountId: string; value: Decimal }[] = [];
    let total = D(0);
    for (const [i, l] of input.lines.entries()) {
      const item = byId.get(l.itemId);
      if (!item || item.type !== "INVENTORY") throw new ValidationError("Only stock-tracked items can be adjusted.", { [`lines.${i}.itemId`]: ["Choose a stock item."] });
      let qty = D(0);
      let unitCost: Decimal;
      let value: Decimal;
      if (input.reason === "REVALUATION") {
        unitCost = D(decimalString(l.newUnitCost));
        value = await revalueItem(tx, ctx, { itemId: item.id, warehouseId: warehouse.id, date, newAvgCost: unitCost, sourceType: "StockAdjustment", sourceId: adj.id, note: number });
      } else {
        qty = toQty(decimalString(l.quantity));
        const cost = /[0-9]/.test(l.unitCost) ? D(decimalString(l.unitCost)) : D(item.avgCost);
        if (qty.isPositive() && cost.isZero()) throw new ValidationError(`${item.name} has no cost yet. Enter what the extra units are worth.`, { [`lines.${i}.unitCost`]: ["Enter a unit cost."] });
        const moved = await recordMovement(tx, ctx, { itemId: item.id, warehouseId: warehouse.id, date, type: "ADJUSTMENT", quantity: qty.abs(), direction: qty.isPositive() ? "in" : "out", unitCost: cost, sourceType: "StockAdjustment", sourceId: adj.id, note: number });
        unitCost = moved.unitCost;
        value = qty.isPositive() ? moved.value : moved.value.negated();
      }
      total = total.plus(value);
      posting.push({ inventoryAccountId: item.inventoryAccountId ?? acc.INVENTORY, value });
      await tx.stockAdjustmentLine.create({ data: { stockAdjustmentId: adj.id, itemId: item.id, lineNo: i + 1, quantity: toDbString(qty), unitCost: unitCost.toFixed(6), value: toDbString(value), note: nullable(l.note) } });
    }

    const lines = buildAdjustmentLines({ number, lines: posting, adjustmentAccountId: acc.STOCK_ADJUSTMENT });
    let journalEntryId: string | null = null;
    if (lines.length) {
      const posted = await postJournal(tx, ctx, { date, source: "STOCK_ADJUSTMENT", sourceType: "StockAdjustment", sourceId: adj.id, memo: `${number}: ${REASON_LABELS[input.reason]} at ${warehouse.name}`, lines });
      journalEntryId = posted.id;
    }
    await tx.stockAdjustment.update({ where: { id: adj.id }, data: { totalValue: toDbString(total), journalEntryId } });
    await recordAudit(ctx, { action: "POST", entity: "StockAdjustment", entityId: adj.id, after: { number, reason: input.reason, value: total.toString(), lines: input.lines.length }, summary: `Posted stock adjustment ${number} (${REASON_LABELS[input.reason].toLowerCase()}) at ${warehouse.name}` }, tx);
    return { id: adj.id, number };
  });
}

export async function voidAdjustment(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const a = await tx.stockAdjustment.findFirst({ where: { id, ...scope(ctx) } });
    if (!a) throw new NotFoundError("Stock adjustment");
    if (a.status === "VOID") throw new ConflictError(`${a.number} is already void.`);
    if (a.reason === "REVALUATION") throw new ConflictError("A revaluation cannot be voided. Revalue the items again to correct it.");
    await reverseMovements(tx, ctx, "StockAdjustment", a.id, a.date);
    if (a.journalEntryId) await reverseJournal(tx, ctx, a.journalEntryId, { memo: `Void ${a.number}: ${reason}` });
    await tx.stockAdjustment.update({ where: { id }, data: { status: "VOID", voidedAt: new Date() } });
    await recordAudit(ctx, { action: "VOID", entity: "StockAdjustment", entityId: id, summary: `Voided stock adjustment ${a.number}: ${reason}` }, tx);
    return { id };
  });
}
