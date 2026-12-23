import "server-only";

import { db } from "@/lib/db";
import { parseListParams } from "@/lib/list-params";
import { STOCK_SORTS, movementWhere, stockOnHand } from "@/server/services/stock/queries";

import { EXPORT_LIMIT, type Exporter } from "./types";

export const stockOnHandExporter: Exporter = {
  module: "inventory",
  title: "Stock on hand",
  columns: [
    { key: "sku", header: "SKU" },
    { key: "name", header: "Item" },
    { key: "category", header: "Category" },
    { key: "unit", header: "Unit" },
    { key: "quantity", header: "On hand", numeric: true },
    { key: "reorder", header: "Reorder level", numeric: true },
    { key: "cost", header: "Average cost", numeric: true },
    { key: "value", header: "Value", numeric: true },
    { key: "low", header: "Low stock" },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: STOCK_SORTS, defaultSort: "name", defaultDir: "asc", extra: ["warehouse", "low", "instock"] });
    const { rows } = await stockOnHand(ctx, { ...p, page: 1, pageSize: EXPORT_LIMIT });
    return rows.map((r) => ({
      sku: r.sku,
      name: r.name,
      category: r.category,
      unit: r.unit,
      quantity: r.quantity.toFixed(4),
      reorder: r.reorderLevel.toFixed(4),
      cost: r.avgCost.toFixed(6),
      value: r.value.toFixed(2),
      low: r.low ? "Yes" : "No",
    }));
  },
};

export const stockLedgerExporter: Exporter = {
  module: "inventory",
  title: "Stock ledger",
  columns: [
    { key: "date", header: "Date" },
    { key: "sku", header: "SKU" },
    { key: "item", header: "Item" },
    { key: "warehouse", header: "Warehouse" },
    { key: "type", header: "Movement" },
    { key: "note", header: "Source" },
    { key: "quantity", header: "Quantity", numeric: true },
    { key: "cost", header: "Unit cost", numeric: true },
    { key: "value", header: "Value", numeric: true },
    { key: "runningQty", header: "Item quantity after", numeric: true },
    { key: "runningValue", header: "Item value after", numeric: true },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: ["date"] as const, defaultSort: "date", extra: ["item", "warehouse", "type"] });
    const rows = await db.stockMovement.findMany({ where: movementWhere(ctx, p), orderBy: [{ date: "asc" }, { createdAt: "asc" }], take: EXPORT_LIMIT, include: { item: { select: { sku: true, name: true } }, warehouse: { select: { name: true } } } });
    return rows.map((m) => ({
      date: m.date.toISOString().slice(0, 10),
      sku: m.item.sku,
      item: m.item.name,
      warehouse: m.warehouse.name,
      type: m.type,
      note: m.note,
      quantity: m.quantity.toFixed(4),
      cost: m.unitCost.toFixed(6),
      value: m.value.toFixed(2),
      runningQty: m.runningQty.toFixed(4),
      runningValue: m.runningValue.toFixed(2),
    }));
  },
};
