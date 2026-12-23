import { z } from "zod";

import { isoDate, optionalMoney, optionalText, positiveMoney, requiredId, requiredText } from "./common";

const clean = (v: string) => v.replace(/,/g, "").trim();
const signedQty = /^-?\d+(\.\d{1,4})?$/;

export const ADJUSTMENT_REASONS = ["STOCK_COUNT", "DAMAGE", "THEFT", "LOSS", "EXPIRY", "REVALUATION", "OTHER"] as const;
export const REASON_LABELS: Record<(typeof ADJUSTMENT_REASONS)[number], string> = {
  STOCK_COUNT: "Stock count",
  DAMAGE: "Damage",
  THEFT: "Theft",
  LOSS: "Loss",
  EXPIRY: "Expiry",
  REVALUATION: "Revaluation",
  OTHER: "Other",
};

export const warehouseSchema = z.object({
  id: z.string().trim(),
  code: requiredText("Code", 20).regex(/^[A-Za-z0-9_-]+$/, "Letters, numbers, - and _ only."),
  name: requiredText("Name", 120),
  addressLine1: optionalText("Address", 200),
  city: optionalText("City", 80),
  phone: optionalText("Phone", 40),
  isDefault: z.boolean(),
});
export type WarehouseInput = z.infer<typeof warehouseSchema>;

export const adjustmentLineSchema = z.object({
  itemId: requiredId("Item"),
  /** Signed change: +5 found, −3 damaged. Ignored for revaluation. */
  quantity: z.string().trim(),
  /** Increases only: what the extra units are worth each. Blank = current average. */
  unitCost: optionalMoney("Unit cost"),
  /** Revaluation only: the new average cost. */
  newUnitCost: optionalMoney("New unit cost"),
  note: optionalText("Note", 200),
});

export const adjustmentSchema = z
  .object({
    date: isoDate("Date"),
    warehouseId: requiredId("Warehouse"),
    reason: z.enum(ADJUSTMENT_REASONS),
    note: optionalText("Note", 1000),
    lines: z.array(adjustmentLineSchema).min(1, "Add at least one item.").max(500),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.lines.forEach((l, i) => {
      if (l.itemId && seen.has(l.itemId)) ctx.addIssue({ code: "custom", message: "This item is already on another line.", path: ["lines", i, "itemId"] });
      seen.add(l.itemId);
      if (v.reason === "REVALUATION") {
        if (!/[0-9]/.test(l.newUnitCost)) ctx.addIssue({ code: "custom", message: "Enter the new unit cost.", path: ["lines", i, "newUnitCost"] });
      } else if (!signedQty.test(clean(l.quantity)) || !/[1-9]/.test(clean(l.quantity))) {
        ctx.addIssue({ code: "custom", message: "Enter a change such as 5 or -3.", path: ["lines", i, "quantity"] });
      }
    });
  });
export type AdjustmentInput = z.infer<typeof adjustmentSchema>;

export const stockTransferSchema = z
  .object({
    date: isoDate("Date"),
    fromWarehouseId: requiredId("From"),
    toWarehouseId: requiredId("To"),
    note: optionalText("Note", 1000),
    lines: z.array(z.object({ itemId: requiredId("Item"), quantity: positiveMoney("Quantity") })).min(1, "Add at least one item.").max(500),
  })
  .superRefine((v, ctx) => {
    if (v.fromWarehouseId && v.fromWarehouseId === v.toWarehouseId) ctx.addIssue({ code: "custom", message: "Choose two different warehouses.", path: ["toWarehouseId"] });
    const seen = new Set<string>();
    v.lines.forEach((l, i) => {
      if (l.itemId && seen.has(l.itemId)) ctx.addIssue({ code: "custom", message: "This item is already on another line.", path: ["lines", i, "itemId"] });
      seen.add(l.itemId);
    });
  });
export type StockTransferInput = z.infer<typeof stockTransferSchema>;

export const stockVoidSchema = z.object({ id: z.string().min(1), reason: z.string().trim().min(3, "Say why, in a few words.").max(500) });
