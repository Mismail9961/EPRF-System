import "server-only";

import { db } from "@/lib/db";
import { D, sum } from "@/lib/money";
import type { ReportRow } from "@/lib/reports/types";
import { ledgerTotals } from "@/server/services/accounts";
import { stockOnHand } from "@/server/services/stock/queries";
import { type TenantContext, scope } from "@/server/tenant";

import { type ReportRunner, date, iso, m, money, q, qty, text, totalRow, truncated } from "./shared";
import type { Prisma } from "@/generated/prisma/client";

async function movements(ctx: TenantContext, where: Prisma.StockMovementWhereInput) {
  const g = await db.stockMovement.groupBy({ by: ["itemId"], where: { ...scope(ctx), ...where }, _sum: { quantity: true, value: true } });
  return new Map(g.map((x) => [x.itemId, { quantity: D(x._sum.quantity ?? 0), value: D(x._sum.value ?? 0) }]));
}
const items = (ctx: TenantContext) => db.item.findMany({ where: { ...scope(ctx), type: "INVENTORY" }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true, inventoryAccountId: true } });
const none = { quantity: D(0), value: D(0) };

export const stockSummaryReport: ReportRunner = async (ctx, p) => {
  const wh = p.filters.warehouse ? { warehouseId: p.filters.warehouse } : {};
  const range = { gte: p.from, lte: p.to };
  const [list, before, received, issued, all] = await Promise.all([
    items(ctx),
    movements(ctx, { ...wh, date: { lt: p.from } }),
    movements(ctx, { ...wh, date: range, quantity: { gt: 0 } }),
    movements(ctx, { ...wh, date: range, quantity: { lt: 0 } }),
    movements(ctx, { ...wh, date: { lte: p.to } }),
  ]);
  const rows = list
    .map((i) => ({ i, o: before.get(i.id) ?? none, r: received.get(i.id) ?? none, s: issued.get(i.id) ?? none, c: all.get(i.id) ?? none }))
    .filter((x) => all.has(x.i.id));
  return {
    columns: [text("name", "Item"), text("sku", "SKU"), qty("opening", "Opening"), qty("in", "Received"), qty("out", "Issued"), qty("closing", "Closing"), money("openingValue", "Opening value"), money("closingValue", "Closing value")],
    rows: rows.length
      ? [
          ...rows.map((x) => ({ id: x.i.id, href: `/items/${x.i.id}`, cells: { name: x.i.name, sku: x.i.sku, opening: q(x.o.quantity), in: q(x.r.quantity), out: q(x.s.quantity.negated()), closing: q(x.c.quantity), openingValue: m(x.o.value), closingValue: m(x.c.value) } })),
          totalRow({ openingValue: m(sum(rows.map((x) => x.o.value))), closingValue: m(sum(rows.map((x) => x.c.value))) }),
        ]
      : [],
  };
};

export const stockValuationReport: ReportRunner = async (ctx, p) => {
  const [list, at, system] = await Promise.all([items(ctx), movements(ctx, { date: { lte: p.to } }), db.ledgerAccount.findFirstOrThrow({ where: { ...scope(ctx), systemKey: "INVENTORY" }, select: { id: true } })]);
  const accountIds = [...new Set([system.id, ...list.map((i) => i.inventoryAccountId).filter((v): v is string => Boolean(v))])];
  const ledger = sum([...(await ledgerTotals(ctx, { ledgerAccountId: { in: accountIds }, date: { lte: p.to } })).values()].map((t) => t.debit.minus(t.credit)));
  const rows = list.map((i) => ({ i, s: at.get(i.id) ?? none })).filter((r) => !r.s.quantity.isZero() || !r.s.value.isZero());
  const total = sum(rows.map((r) => r.s.value));
  const diff = ledger.minus(total).toDecimalPlaces(2);
  return {
    columns: [text("name", "Item"), text("sku", "SKU"), qty("quantity", "Quantity"), money("cost", "Average cost"), money("value", "Value")],
    rows: rows.length ? [...rows.map((r) => ({ id: r.i.id, href: `/items/${r.i.id}`, cells: { name: r.i.name, sku: r.i.sku, quantity: q(r.s.quantity), cost: r.s.quantity.isZero() ? null : m(r.s.value.dividedBy(r.s.quantity)), value: m(r.s.value) } })), totalRow({ value: m(total) })] : [],
    notes: [diff.isZero() ? "Agrees with the inventory accounts in the ledger." : `The inventory accounts in the ledger show ${m(ledger)}, a difference of ${m(diff)}. Look for manual journals on those accounts.`],
  };
};

const MOVEMENT_LABELS: Record<string, string> = { OPENING: "Opening", PURCHASE: "Purchase", SALE: "Sale", RETURN_IN: "Customer return", RETURN_OUT: "Supplier return", ADJUSTMENT: "Adjustment", TRANSFER_IN: "Transfer in", TRANSFER_OUT: "Transfer out" };

export const stockMovementReport: ReportRunner = async (ctx, p) => {
  const where: Prisma.StockMovementWhereInput = { ...scope(ctx), date: { gte: p.from, lte: p.to }, ...(p.filters.item ? { itemId: p.filters.item } : {}), ...(p.filters.warehouse ? { warehouseId: p.filters.warehouse } : {}) };
  const [list, total] = await Promise.all([
    db.stockMovement.findMany({ where, orderBy: [{ date: "asc" }, { createdAt: "asc" }], take: p.limit + 1, include: { item: { select: { name: true, sku: true } }, warehouse: { select: { name: true } } } }),
    db.stockMovement.aggregate({ where, _sum: { value: true } }),
  ]);
  const rows: ReportRow[] = list.slice(0, p.limit).map((x) => ({
    id: x.id,
    href: `/items/${x.itemId}`,
    cells: { name: x.item.name, date: iso(x.date), type: MOVEMENT_LABELS[x.type] ?? x.type, note: x.note, warehouse: x.warehouse.name, quantity: q(x.quantity), cost: m(x.unitCost), value: m(x.value) },
  }));
  if (rows.length) rows.push(totalRow({ value: m(total._sum.value ?? 0) }, "Net change"));
  return { columns: [text("name", "Item"), date("date", "Date"), text("type", "Movement"), text("note", "Source"), text("warehouse", "Warehouse"), qty("quantity", "Quantity"), money("cost", "Unit cost"), money("value", "Value")], rows, notes: list.length > p.limit ? [truncated(p.limit)] : [] };
};

export const lowStockReport: ReportRunner = async (ctx, p) => {
  const { rows } = await stockOnHand(ctx, { q: "", page: 1, pageSize: p.limit, sort: "name", dir: "asc", status: "", from: "", to: "", party: "", extra: { low: "1" } });
  return {
    columns: [text("name", "Item"), text("sku", "SKU"), text("category", "Category"), qty("quantity", "On hand"), qty("reorder", "Reorder level"), qty("short", "Below level by"), money("cost", "Average cost")],
    rows: rows.map((r) => ({ id: r.id, href: `/items/${r.id}`, cells: { name: r.name, sku: r.sku, category: r.category, quantity: q(r.total), reorder: q(r.reorderLevel), short: q(r.reorderLevel.minus(r.total)), cost: m(r.avgCost) } })),
  };
};
