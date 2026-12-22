import { z } from "zod";

import { optionalText, requiredText } from "./common";

export const unitSchema = z.object({
  id: z.string().trim(),
  name: requiredText("Name", 40),
  symbol: requiredText("Symbol", 12),
  precision: z.enum(["0", "1", "2", "3", "4"], { message: "Choose decimal places." }),
});
export type UnitInput = z.infer<typeof unitSchema>;

export const paymentTermSchema = z.object({
  id: z.string().trim(),
  name: requiredText("Name", 60),
  days: z.string().trim().regex(/^\d{1,3}$/, "Enter days as a whole number up to 999."),
  isDefault: z.boolean(),
});
export type PaymentTermInput = z.infer<typeof paymentTermSchema>;

export const categorySchema = z.object({
  id: z.string().trim(),
  name: requiredText("Name", 80),
  description: optionalText("Description", 300),
});
export type CategoryInput = z.infer<typeof categorySchema>;
