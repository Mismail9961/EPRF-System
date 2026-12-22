import { z } from "zod";

import { isoDate, optionalId, optionalText, percent, requiredText } from "./common";

export const TAX_KINDS = ["SALES", "WITHHOLDING", "OTHER"] as const;
export const TAX_KIND_LABELS: Record<(typeof TAX_KINDS)[number], string> = {
  SALES: "Sales tax / VAT",
  WITHHOLDING: "Withholding tax",
  OTHER: "Other tax",
};

export const taxRateSchema = z.object({
  id: z.string().trim(),
  name: requiredText("Name", 80),
  rate: percent("Rate"),
  kind: z.enum(TAX_KINDS),
  isCompound: z.boolean(),
  outputAccountId: optionalId(),
  inputAccountId: optionalId(),
  isDefault: z.boolean(),
});
export type TaxRateInput = z.infer<typeof taxRateSchema>;

export const filingPeriodSchema = z
  .object({ name: requiredText("Name", 80), startDate: isoDate("Start date"), endDate: isoDate("End date") })
  .refine((v) => v.endDate >= v.startDate, { message: "The end date must be on or after the start date.", path: ["endDate"] });
export type FilingPeriodInput = z.infer<typeof filingPeriodSchema>;

export const filingStepSchema = z.object({
  id: z.string().min(1),
  step: z.enum(["FILED", "PAID", "REOPEN"]),
  date: isoDate("Date"),
  reference: optionalText("Reference", 120),
  note: optionalText("Note", 1000),
});
export type FilingStepInput = z.infer<typeof filingStepSchema>;
