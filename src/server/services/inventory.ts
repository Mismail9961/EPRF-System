import "server-only";

import type { Prisma, StockMovementType } from "@/generated/prisma/client";
import { InsufficientStockError, NotFoundError } from "@/lib/errors";
import { D, type Decimal, type Numericish, toDbString, toQty } from "@/lib/money";
import { applyInbound, applyOutbound, costState } from "@/server/posting/costing";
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
  const locked = await tx.$queryRaw<{ id: string; name: string; avgCost: string; type: string }[]>`
    SELECT id, name, "avgCost"::text AS "avgCost", type::text AS type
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
    after = applyInbound(before, qty, unitCost);
  } else {
    if (hereQty.lessThan(qty)) throw new InsufficientStockError(item.name, hereQty.toString(), qty.toString());
    after = applyOutbound(before, qty);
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

  return { unitCost, value: after.movementValue };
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
    await recordMovement(tx, ctx, {
      itemId: mv.itemId,
      warehouseId: mv.warehouseId,
      date,
      type: mv.type,
      quantity: q.abs(),
      direction: q.isNegative() ? "in" : "out",
      unitCost: mv.unitCost,
      sourceType: `${sourceType}:void`,
      sourceId,
      sourceLineId: mv.sourceLineId ?? undefined,
      note: "Reversal",
    });
  }
}
