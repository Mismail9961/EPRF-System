import "server-only";

import type { Prisma, StockMovementType } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, type Decimal } from "@/lib/money";
import { ledgerTotals } from "@/server/services/accounts";
import { type TenantContext, scope } from "@/server/tenant";

export const STOCK_SORTS = ["name", "sku", "quantity", "value"] as const;
export const MOVEMENT_TYPES: StockMovementType[] = ["OPENING", "PURCHASE", "SALE", "RETURN_IN", "RETURN_OUT", "ADJUSTMENT", "TRANSFER_IN", "TRANSFER_OUT"];

export interface StockRow {
  id: string;
  sku: string;
  name: string;
  unit: string | null;
  category: string | null;
  avgCost: Decimal;
  reorderLevel: Decimal;
  /** In the chosen warehouse, or everywhere. */
  quantity: Decimal;
  total: Decimal;
  value: Decimal;
  low: boolean;
  byWarehouse: { warehouseId: string; quantity: Decimal }[];
}

/**
 * Stock on hand for every stock-tracked item. Low stock compares the
 * company-wide quantity with the reorder level. Filtering and sorting happen
 * here because "low" depends on a sum the database cannot index.
 */
export async function stockOnHand(ctx: TenantContext, p: ListParams<(typeof STOCK_SORTS)[number]>) {
  const warehouseId = p.extra.warehouse || "";
  const items = await db.item.findMany({
    where: { ...scope(ctx), type: "INVENTORY", isActive: true, ...(p.q ? { OR: [{ name: { contains: p.q, mode: "insensitive" } }, { sku: { contains: p.q, mode: "insensitive" } }, { barcode: { contains: p.q, mode: "insensitive" } }] } : {}) },
    select: { id: true, sku: true, name: true, avgCost: true, reorderLevel: true, unit: { select: { symbol: true } }, category: { select: { name: true } }, stockLevels: { select: { warehouseId: true, quantity: true } } },
  });
  let rows: StockRow[] = items.map((i) => {
    const total = i.stockLevels.reduce((s, l) => s.plus(D(l.quantity)), D(0));
    const quantity = warehouseId ? D(i.stockLevels.find((l) => l.warehouseId === warehouseId)?.quantity ?? 0) : total;
    const reorder = D(i.reorderLevel);
    return {
      id: i.id,
      sku: i.sku,
      name: i.name,
      unit: i.unit?.symbol ?? null,
      category: i.category?.name ?? null,
      avgCost: D(i.avgCost),
      reorderLevel: reorder,
      quantity,
      total,
      value: quantity.times(D(i.avgCost)),
      low: reorder.greaterThan(0) && total.lessThanOrEqualTo(reorder),
      byWarehouse: i.stockLevels.filter((l) => !D(l.quantity).isZero()).map((l) => ({ warehouseId: l.warehouseId, quantity: D(l.quantity) })),
    };
  });
  if (p.extra.low === "1") rows = rows.filter((r) => r.low);
  if (p.extra.instock === "1") rows = rows.filter((r) => r.quantity.greaterThan(0));
  const sign = p.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    if (p.sort === "quantity") return sign * a.quantity.comparedTo(b.quantity);
    if (p.sort === "value") return sign * a.value.comparedTo(b.value);
    if (p.sort === "sku") return sign * a.sku.localeCompare(b.sku);
    return sign * a.name.localeCompare(b.name);
  });
  const totals = { value: rows.reduce((s, r) => s.plus(r.value), D(0)), low: rows.filter((r) => r.low).length };
  const { skip, take } = paginate(p);
  return { rows: rows.slice(skip, skip + take), total: rows.length, totals };
}

/** Stock valuation against the Inventory accounts in the ledger: they should agree. */
export async function valuationCheck(ctx: TenantContext) {
  const [items, system] = await Promise.all([
    db.item.findMany({ where: { ...scope(ctx), type: "INVENTORY" }, select: { avgCost: true, inventoryAccountId: true, stockLevels: { select: { quantity: true } } } }),
    db.ledgerAccount.findFirst({ where: { ...scope(ctx), systemKey: "INVENTORY" }, select: { id: true } }),
  ]);
  const stock = items.reduce((s, i) => s.plus(i.stockLevels.reduce((q, l) => q.plus(D(l.quantity)), D(0)).times(D(i.avgCost))), D(0));
  const accountIds = [...new Set([system?.id, ...items.map((i) => i.inventoryAccountId)].filter((x): x is string => Boolean(x)))];
  const totals = accountIds.length ? await ledgerTotals(ctx, { ledgerAccountId: { in: accountIds } }) : new Map();
  let ledger = D(0);
  for (const t of totals.values()) ledger = ledger.plus(t.debit.minus(t.credit));
  return { stock, ledger, difference: ledger.minus(stock) };
}

export async function itemOptions(ctx: TenantContext) {
  const rows = await db.item.findMany({ where: { ...scope(ctx), type: "INVENTORY", isActive: true }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true, avgCost: true, stockLevels: { select: { warehouseId: true, quantity: true } } } });
  return rows.map((r) => ({
    value: r.id,
    label: r.name,
    hint: r.sku,
    avgCost: D(r.avgCost).toString(),
    onHand: Object.fromEntries(r.stockLevels.map((l) => [l.warehouseId, D(l.quantity).toString()])) as Record<string, string>,
  }));
}

export const LEDGER_SORTS = ["date"] as const;

export function movementWhere(ctx: TenantContext, p: ListParams): Prisma.StockMovementWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.extra.item ? { itemId: p.extra.item } : {}),
    ...(p.extra.warehouse ? { warehouseId: p.extra.warehouse } : {}),
    ...(p.extra.type && (MOVEMENT_TYPES as string[]).includes(p.extra.type) ? { type: p.extra.type as StockMovementType } : {}),
    ...(range ? { date: range } : {}),
    ...(p.q ? { OR: [{ note: { contains: p.q, mode: "insensitive" } }, { item: { name: { contains: p.q, mode: "insensitive" } } }, { item: { sku: { contains: p.q, mode: "insensitive" } } }] } : {}),
  };
}

export async function stockLedger(ctx: TenantContext, p: ListParams<(typeof LEDGER_SORTS)[number]>) {
  const where = movementWhere(ctx, p);
  const [rows, total, sums] = await Promise.all([
    db.stockMovement.findMany({ where, orderBy: [{ date: p.dir }, { createdAt: p.dir }], ...paginate(p), include: { item: { select: { id: true, sku: true, name: true } }, warehouse: { select: { name: true } } } }),
    db.stockMovement.count({ where }),
    db.stockMovement.aggregate({ where, _sum: { quantity: true, value: true } }),
  ]);
  return { rows, total, net: { quantity: D(sums._sum.quantity ?? 0), value: D(sums._sum.value ?? 0) } };
}
