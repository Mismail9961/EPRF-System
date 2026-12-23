import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, toDbString, toQty } from "@/lib/money";
import type { StockTransferInput } from "@/lib/validations/inventory";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { recordMovement, reverseMovements } from "@/server/services/inventory";
import { nextNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

export const STOCK_TRANSFER_SORTS = ["date", "number", "value"] as const;

export function stockTransferWhere(ctx: TenantContext, p: ListParams): Prisma.StockTransferWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.status === "POSTED" || p.status === "VOID" ? { status: p.status } : {}),
    ...(p.extra.warehouse ? { OR: [{ fromWarehouseId: p.extra.warehouse }, { toWarehouseId: p.extra.warehouse }] } : {}),
    ...(range ? { date: range } : {}),
    ...(p.q ? { AND: [{ OR: [{ number: { contains: p.q, mode: "insensitive" } }, { note: { contains: p.q, mode: "insensitive" } }, { lines: { some: { item: { name: { contains: p.q, mode: "insensitive" } } } } }] }] } : {}),
  };
}

export async function listStockTransfers(ctx: TenantContext, p: ListParams<(typeof STOCK_TRANSFER_SORTS)[number]>) {
  const where = stockTransferWhere(ctx, p);
  const orderBy: Prisma.StockTransferOrderByWithRelationInput[] = p.sort === "number" ? [{ number: p.dir }] : p.sort === "value" ? [{ totalValue: p.dir }] : [{ date: p.dir }, { createdAt: p.dir }];
  const [rows, total] = await Promise.all([
    db.stockTransfer.findMany({ where, orderBy, ...paginate(p), include: { fromWarehouse: { select: { name: true } }, toWarehouse: { select: { name: true } }, _count: { select: { lines: true } } } }),
    db.stockTransfer.count({ where }),
  ]);
  return { rows, total };
}

export async function getStockTransfer(ctx: TenantContext, id: string) {
  const t = await db.stockTransfer.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      fromWarehouse: { select: { id: true, name: true } },
      toWarehouse: { select: { id: true, name: true } },
      lines: { orderBy: { lineNo: "asc" }, include: { item: { select: { id: true, sku: true, name: true } } } },
    },
  });
  if (!t) throw new NotFoundError("Stock transfer");
  return t;
}

/**
 * Move stock between warehouses. Costing is company-wide (D4), so each line
 * leaves at the average and arrives carrying exactly that value: the average
 * and the ledger are untouched, and no journal is written (D35).
 */
export async function createStockTransfer(ctx: TenantContext, input: StockTransferInput) {
  return db.$transaction(async (tx) => {
    const date = parseDate(input.date);
    const [from, to] = await Promise.all([
      tx.warehouse.findFirst({ where: { id: input.fromWarehouseId, ...scope(ctx), isActive: true }, select: { id: true, name: true } }),
      tx.warehouse.findFirst({ where: { id: input.toWarehouseId, ...scope(ctx), isActive: true }, select: { id: true, name: true } }),
    ]);
    if (!from) throw new ValidationError("Choose an active warehouse to move from.", { fromWarehouseId: ["Choose an active warehouse."] });
    if (!to) throw new ValidationError("Choose an active warehouse to move to.", { toWarehouseId: ["Choose an active warehouse."] });
    const number = await nextNumber(tx, ctx.organizationId, "STOCK_TRANSFER", date);
    const transfer = await tx.stockTransfer.create({ data: { ...scope(ctx), number, date, fromWarehouseId: from.id, toWarehouseId: to.id, status: "POSTED", note: nullable(input.note) } });
    let total = D(0);
    for (const [i, l] of input.lines.entries()) {
      const qty = toQty(decimalString(l.quantity));
      const out = await recordMovement(tx, ctx, { itemId: l.itemId, warehouseId: from.id, date, type: "TRANSFER_OUT", quantity: qty, direction: "out", sourceType: "StockTransfer", sourceId: transfer.id, note: `${number} to ${to.name}` });
      await recordMovement(tx, ctx, { itemId: l.itemId, warehouseId: to.id, date, type: "TRANSFER_IN", quantity: qty, direction: "in", unitCost: out.unitCost, exactValue: out.value, sourceType: "StockTransfer", sourceId: transfer.id, note: `${number} from ${from.name}` });
      total = total.plus(out.value);
      await tx.stockTransferLine.create({ data: { stockTransferId: transfer.id, itemId: l.itemId, lineNo: i + 1, quantity: toDbString(qty), unitCost: out.unitCost.toFixed(6), value: toDbString(out.value) } });
    }
    await tx.stockTransfer.update({ where: { id: transfer.id }, data: { totalValue: toDbString(total) } });
    await recordAudit(ctx, { action: "POST", entity: "StockTransfer", entityId: transfer.id, after: { number, lines: input.lines.length, value: total.toString() }, summary: `Moved stock from ${from.name} to ${to.name} (${number})` }, tx);
    return { id: transfer.id, number };
  });
}

export async function voidStockTransfer(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const t = await tx.stockTransfer.findFirst({ where: { id, ...scope(ctx) } });
    if (!t) throw new NotFoundError("Stock transfer");
    if (t.status === "VOID") throw new ConflictError(`${t.number} is already void.`);
    await reverseMovements(tx, ctx, "StockTransfer", t.id, t.date);
    await tx.stockTransfer.update({ where: { id }, data: { status: "VOID", voidedAt: new Date() } });
    await recordAudit(ctx, { action: "VOID", entity: "StockTransfer", entityId: id, summary: `Voided stock transfer ${t.number}: ${reason}` }, tx);
    return { id };
  });
}
