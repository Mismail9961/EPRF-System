import { z } from "zod";

import { isoDate, optionalId, optionalIsoDate, optionalText, positiveMoney, requiredId, requiredText } from "./common";

export const RECURRENCE_FREQUENCIES = ["WEEKLY", "FORTNIGHTLY", "MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

export const FREQUENCY_LABELS: Record<RecurrenceFrequency, string> = {
  WEEKLY: "Weekly",
  FORTNIGHTLY: "Every two weeks",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  HALF_YEARLY: "Every six months",
  YEARLY: "Yearly",
};

/** A direct expense: money out of a bank or cash account. `amount` is before tax. */
export const expenseSchema = z.object({
  date: isoDate("Date"),
  bankAccountId: requiredId("Paid from"),
  expenseAccountId: requiredId("Expense account"),
  amount: positiveMoney("Amount"),
  taxRateId: optionalId(),
  jobId: optionalId(),
  partyId: optionalId(),
  reference: optionalText("Reference", 120),
  description: optionalText("Description", 1000),
  receiptUrl: z.string().trim().max(2000),
});
export type ExpenseInput = z.infer<typeof expenseSchema>;

export const voidExpenseSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(3, "Say why, in a few words.").max(500),
});

export const recurringExpenseSchema = z
  .object({
    id: z.string().trim(),
    name: requiredText("Name", 120),
    frequency: z.enum(RECURRENCE_FREQUENCIES),
    startDate: isoDate("Starts on"),
    endDate: optionalIsoDate("Ends on"),
    bankAccountId: requiredId("Paid from"),
    expenseAccountId: requiredId("Expense account"),
    amount: positiveMoney("Amount"),
    taxRateId: optionalId(),
    jobId: optionalId(),
    description: optionalText("Description", 1000),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: "It cannot end before it starts.", path: ["endDate"] });
export type RecurringExpenseInput = z.infer<typeof recurringExpenseSchema>;
