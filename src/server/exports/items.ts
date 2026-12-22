import "server-only";

import { db } from "@/lib/db";
import { parseListParams } from "@/lib/list-params";
import { D } from "@/lib/money";
import { ITEM_TYPE_LABELS } from "@/lib/validations/items";
import { ITEM_SORTS, itemWhere, stockOnHand } from "@/server/services/items";

import { EXPORT_LIMIT, type Exporter } from "./types";

export const itemsExporter: Exporter = {
  module: "items",
  title: "Items",
  columns: [
    { key: "sku", header: "SKU" },
    { key: "name", header: "Name" },
    { key: "type", header: "Type" },
    { key: "category", header: "Category" },
    { key: "unit", header: "Unit" },
    { key: "barcode", header: "Barcode" },
    { key: "salePrice", header: "Sale price", numeric: true },
    { key: "purchasePrice", header: "Purchase price", numeric: true },
    { key: "avgCost", header: "Average cost", numeric: true },
    { key: "onHand", header: "On hand", numeric: true },
    { key: "value", header: "Stock value", numeric: true },
    { key: "reorderLevel", header: "Reorder level", numeric: true },
    { key: "active", header: "Active" },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: ITEM_SORTS, defaultSort: "name", defaultDir: "asc", extra: ["type", "category", "stock"] });
    const rows = await db.item.findMany({
      where: itemWhere(ctx, p),
      orderBy: { [p.sort]: p.dir },
      take: EXPORT_LIMIT,
      include: { category: { select: { name: true } }, unit: { select: { symbol: true } } },
    });
    const onHand = await stockOnHand(ctx, rows.map((r) => r.id));
    return rows
      .map((r) => {
        const qty = onHand.get(r.id) ?? D(0);
        return { r, qty, low: r.type === "INVENTORY" && D(r.reorderLevel).greaterThan(0) && qty.lessThanOrEqualTo(D(r.reorderLevel)) };
      })
      .filter((x) => p.extra.stock !== "low" || x.low)
      .map(({ r, qty }) => ({
        sku: r.sku,
        name: r.name,
        type: ITEM_TYPE_LABELS[r.type],
        category: r.category?.name ?? null,
        unit: r.unit?.symbol ?? null,
        barcode: r.barcode,
        salePrice: D(r.salePrice).toFixed(2),
        purchasePrice: D(r.purchasePrice).toFixed(2),
        avgCost: D(r.avgCost).toFixed(4),
        onHand: r.type === "INVENTORY" ? qty.toFixed(4) : null,
        value: r.type === "INVENTORY" ? qty.times(D(r.avgCost)).toFixed(2) : null,
        reorderLevel: D(r.reorderLevel).toFixed(4),
        active: r.isActive ? "Yes" : "No",
      }));
  },
};
