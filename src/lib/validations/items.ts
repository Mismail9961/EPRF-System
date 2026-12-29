import { z } from "zod";

import { fbrItemFields } from "./fbr";
import { isoDate, optionalId, optionalMoney, optionalQuantity, optionalText, requiredText } from "./common";

export const ITEM_TYPES = ["INVENTORY", "NON_INVENTORY", "SERVICE"] as const;
export const ITEM_TYPE_LABELS: Record<(typeof ITEM_TYPES)[number], string> = {
  INVENTORY: "Stock item",
  NON_INVENTORY: "Non-stock item",
  SERVICE: "Service",
};

const openingLine = z.object({ warehouseId: z.string().min(1), quantity: optionalQuantity("Quantity"), unitCost: optionalMoney("Unit cost") });

export const itemSchema = z
  .object({
    id: z.string().trim(),
    type: z.enum(ITEM_TYPES),
    name: requiredText("Name", 160),
    sku: optionalText("SKU", 60),
    barcode: optionalText("Barcode", 60),
    description: optionalText("Description", 2000),
    categoryId: optionalId(),
    unitId: optionalId(),
    salePrice: optionalMoney("Sale price"),
    purchasePrice: optionalMoney("Purchase price"),
    salesTaxRateId: optionalId(),
    purchaseTaxRateId: optionalId(),
    incomeAccountId: optionalId(),
    expenseAccountId: optionalId(),
    inventoryAccountId: optionalId(),
    reorderLevel: optionalQuantity("Reorder level"),
    imageUrl: optionalText("Image", 500),
    openingDate: z.string().trim(),
    opening: z.array(openingLine).max(100),
    ...fbrItemFields,
  })
  .superRefine((v, ctx) => {
    const hasStock = v.opening.some((o) => /[1-9]/.test(o.quantity));
    if (hasStock) {
      if (v.type !== "INVENTORY") ctx.addIssue({ code: "custom", message: "Only stock items carry stock.", path: ["type"] });
      const d = isoDate("Opening stock date").safeParse(v.openingDate);
      if (!d.success) ctx.addIssue({ code: "custom", message: "Give the date the opening stock is as at.", path: ["openingDate"] });
    }
  });
export type ItemInput = z.infer<typeof itemSchema>;
export const createItemSchema = itemSchema.refine((v) => v.id === "", { message: "This form cannot update an item.", path: ["name"] });
export const updateItemSchema = itemSchema.refine((v) => v.id !== "", { message: "Missing item.", path: ["name"] });
