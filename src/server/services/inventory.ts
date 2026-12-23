import "server-only";

import type { Prisma, StockMovementType } from "@/generated/prisma/client";
import { ConflictError, InsufficientStockError, NotFoundError } from "@/lib/errors";
import { D, type Decimal, type Numericish, toDbString, toQty } from "@/lib/money";
import { parseRole, resolvePermissions } from "@/lib/permissions";
import { applyInbound, applyOutbound, applyRevaluation, costState } from "@/server/posting/costing";
import type { TenantContext } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

export interface MovementInput {
  itemId: string;
  warehouseId: string;
  date: Date;
  type: StockMovementType;
  /** Always positive; `direction` says which way it moves. */
  quantity: Numericish;
  direction: "in" | "out";
  /** Inbound only: the receipt's unit cost. Outbound leaves at the average. */
  unitCost?: Numericish;
  sourceType?: string;
  sourceId?: string;
  sourceLineId?: string;
  note?: string;
  /** Reversals only: move exactly this value, so stock and the reversed journal agree. */
  exactValue?: Numericish;
}

export interface MovementResult {
  unitCost: Decimal;
  /** Value of the movement, always positive. Post it to Inventory / COGS. */
  value: Decimal;
}

/**
 * The only writer of StockLevel and StockMovement. Locks the item row so two
 * postings cannot compute the same average at once, refuses to issue more than
 * the warehouse holds, re-averages on receipts and records running totals.
 */
export async function recordMovement(tx: Tx, ctx: TenantContext, m: MovementInput): Promise<MovementResult> {
  const locked = await tx.$queryRaw<{ id: string; name: string; avgCost: string; type: string; reorderLevel: string }[]>`
    SELECT id, name, "avgCost"::text AS "avgCost", type::text AS type, "reorderLevel"::text AS "reorderLevel"
    FROM item WHERE id = ${m.itemId} AND "organizationId" = ${ctx.organizationId}
    FOR UPDATE`;
  const item = locked[0];
  if (!item) throw new NotFoundError("Item");
  if (item.type !== "INVENTORY") throw new NotFoundError(`Stock-tracked item ${item.name}`);

  const warehouse = await tx.warehouse.findFirst({ where: { id: m.warehouseId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!warehouse) throw new NotFoundError("Warehouse");

  const qty = toQty(m.quantity);
  const [totals, here] = await Promise.all([
    tx.stockLevel.aggregate({ where: { organizationId: ctx.organizationId, itemId: m.itemId }, _sum: { quantity: true } }),
    tx.stockLevel.findUnique({ where: { itemId_warehouseId: { itemId: m.itemId, warehouseId: m.warehouseId } } }),
  ]);
  const before = costState(totals._sum.quantity ?? 0, item.avgCost);
  const hereQty = D(here?.quantity ?? 0);

  let after;
  let unitCost: Decimal;
  if (m.direction === "in") {
    unitCost = D(m.unitCost ?? item.avgCost);
    after = applyInbound(before, qty, unitCost, m.exactValue);
  } else {
    if (hereQty.lessThan(qty)) throw new InsufficientStockError(item.name, hereQty.toString(), qty.toString());
    after = applyOutbound(before, qty, m.exactValue);
    unitCost = after.unitCost;
  }

  const newHere = m.direction === "in" ? hereQty.plus(qty) : hereQty.minus(qty);
  await tx.stockLevel.upsert({
    where: { itemId_warehouseId: { itemId: m.itemId, warehouseId: m.warehouseId } },
    create: { organizationId: ctx.organizationId, itemId: m.itemId, warehouseId: m.warehouseId, quantity: toDbString(newHere) },
    update: { quantity: toDbString(newHere) },
  });
  await tx.item.update({ where: { id: m.itemId }, data: { avgCost: after.avgCost.toFixed(6) } });

  await tx.stockMovement.create({
    data: {
      organizationId: ctx.organizationId,
      itemId: m.itemId,
      warehouseId: m.warehouseId,
      date: m.date,
      type: m.type,
      quantity: toDbString(m.direction === "in" ? qty : qty.negated()),
      unitCost: unitCost.toFixed(6),
      value: toDbString(m.direction === "in" ? after.movementValue : after.movementValue.negated()),
      runningQty: toDbString(after.quantity),
      runningValue: toDbString(after.value),
      sourceType: m.sourceType ?? null,
      sourceId: m.sourceId ?? null,
      sourceLineId: m.sourceLineId ?? null,
      note: m.note ?? null,
    },
  });

  if (m.direction === "out") await notifyIfLow(tx, ctx, item, before.quantity, after.quantity);
  return { unitCost, value: after.movementValue };
}

/** Tell everyone who can see inventory when an item first drops to its reorder level. */
async function notifyIfLow(tx: Tx, ctx: TenantContext, item: { id: string; name: string; reorderLevel: string }, before: Decimal, after: Decimal) {
  const level = D(item.reorderLevel);
  if (!level.greaterThan(0) || !before.greaterThan(level) || after.greaterThan(level)) return;
  const members = await tx.member.findMany({ where: { organizationId: ctx.organizationId }, select: { userId: true, role: true, permissions: { select: { module: true, action: true, allowed: true } } } });
  const recipients = members.filter((mb) => resolvePermissions(parseRole(mb.role), mb.permissions).has("inventory:view"));
  if (recipients.length === 0) return;
  await tx.notification.createMany({
    data: recipients.map((r) => ({
      organizationId: ctx.organizationId,
      userId: r.userId,
      type: "LOW_STOCK",
      title: `${item.name} is low on stock`,
      body: `${toQty(after).toString()} left across all warehouses; reorder level is ${level.toString()}.`,
      link: `/inventory/stock-on-hand?low=1&q=${encodeURIComponent(item.name)}`,
    })),
  });
}

/**
 * Change an item's average cost without moving quantity (D35). Writes a
 * zero-quantity ADJUSTMENT movement carrying the change in value, in the
 * given warehouse. Returns that change: positive is a write-up.
 */
export async function revalueItem(tx: Tx, ctx: TenantContext, r: { itemId: string; warehouseId: string; date: Date; newAvgCost: Numericish; sourceType: string; sourceId: string; sourceLineId?: string; note?: string }): Promise<Decimal> {
  const locked = await tx.$queryRaw<{ id: string; name: string; avgCost: string; type: string }[]>`
    SELECT id, name, "avgCost"::text AS "avgCost", type::text AS type
    FROM item WHERE id = ${r.itemId} AND "organizationId" = ${ctx.organizationId}
    FOR UPDATE`;
  const item = locked[0];
  if (!item) throw new NotFoundError("Item");
  if (item.type !== "INVENTORY") throw new NotFoundError(`Stock-tracked item ${item.name}`);
  const totals = await tx.stockLevel.aggregate({ where: { organizationId: ctx.organizationId, itemId: r.itemId }, _sum: { quantity: true } });
  const after = applyRevaluation(costState(totals._sum.quantity ?? 0, item.avgCost), r.newAvgCost);
  await tx.item.update({ where: { id: r.itemId }, data: { avgCost: after.avgCost.toFixed(6) } });
  await tx.stockMovement.create({
    data: {
      organizationId: ctx.organizationId,
      itemId: r.itemId,
      warehouseId: r.warehouseId,
      date: r.date,
      type: "ADJUSTMENT",
      quantity: "0",
      unitCost: after.avgCost.toFixed(6),
      value: toDbString(after.movementValue),
      runningQty: toDbString(after.quantity),
      runningValue: toDbString(after.value),
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      sourceLineId: r.sourceLineId ?? null,
      note: r.note ?? "Revaluation",
    },
  });
  return after.movementValue;
}

/**
 * Undo the movements a source wrote (voiding a document): each is replayed in
 * the opposite direction at the cost it moved at, so value returns exactly.
 */
export async function reverseMovements(tx: Tx, ctx: TenantContext, sourceType: string, sourceId: string, date: Date) {
  const moves = await tx.stockMovement.findMany({
    where: { organizationId: ctx.organizationId, sourceType, sourceId },
    orderBy: { createdAt: "desc" },
  });
  for (const mv of moves) {
    const q = D(mv.quantity);
    // A revaluation moves no quantity; it is undone by revaluing, not by moving stock.
    if (q.isZero()) throw new ConflictError("This includes a revaluation, which cannot be voided. Revalue the item again instead.");
    await recordMovement(tx, ctx, {
      itemId: mv.itemId,
      warehouseId: mv.warehouseId,
      date,
      type: mv.type,
      quantity: q.abs(),
      direction: q.isNegative() ? "in" : "out",
      unitCost: mv.unitCost,
      exactValue: D(mv.value).abs(),
      sourceType: `${sourceType}:void`,
      sourceId,
      sourceLineId: mv.sourceLineId ?? undefined,
      note: "Reversal",
    });
  }
}
