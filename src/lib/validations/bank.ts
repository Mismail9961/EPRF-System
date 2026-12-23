import { z } from "zod";

import { isoDate, optionalId, optionalIsoDate, optionalMoney, optionalText, positiveMoney, requiredId, requiredText, signedMoney } from "./common";

const clean = (v: string) => v.replace(/,/g, "").trim();
const hasValue = (v: string) => /[1-9]/.test(clean(v));

export const PAYMENT_METHODS = ["CASH", "CHEQUE", "BANK_TRANSFER", "CARD", "ONLINE", "OTHER"] as const;
export const METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  CASH: "Cash",
  CHEQUE: "Cheque",
  BANK_TRANSFER: "Bank transfer",
  CARD: "Card",
  ONLINE: "Online",
  OTHER: "Other",
};

export const bankAccountSchema = z.object({
  id: z.string().trim(),
  name: requiredText("Name", 120),
  kind: z.enum(["BANK", "CASH"]),
  bankName: optionalText("Bank", 120),
  accountNumber: optionalText("Account number", 60),
  iban: optionalText("IBAN", 40),
  branch: optionalText("Branch", 120),
  currency: z.string().trim().length(3, "Choose a currency."),
  /** Only on create: posts Dr bank / Cr Opening Balance Equity. Negative = overdrawn. */
  openingBalance: z.string().trim().refine((v) => v === "" || /^-?\d+(\.\d+)?$/.test(clean(v)), "Opening balance must be a number."),
  openingDate: optionalIsoDate("Opening date"),
  isDefault: z.boolean(),
});
export type BankAccountInput = z.infer<typeof bankAccountSchema>;

export const paymentSchema = z
  .object({
    direction: z.enum(["RECEIVE", "PAY"]),
    partyId: requiredId("Customer or supplier"),
    bankAccountId: requiredId("Bank or cash account"),
    date: isoDate("Date"),
    method: z.enum(PAYMENT_METHODS),
    reference: optionalText("Reference", 120),
    chequeNumber: optionalText("Cheque number", 40),
    chequeDueDate: optionalIsoDate("Cheque date"),
    currency: z.string().trim().length(3),
    exchangeRate: optionalMoney("Exchange rate"),
    amount: positiveMoney("Amount"),
    withholdingTaxRateId: optionalId(),
    withholdingTaxAmount: optionalMoney("Tax withheld"),
    notes: optionalText("Notes", 2000),
    allocations: z.array(z.object({ documentId: z.string().min(1), amount: optionalMoney("Amount") })).max(500),
  })
  .superRefine((v, ctx) => {
    if (v.method === "CHEQUE" && !v.chequeNumber) ctx.addIssue({ code: "custom", message: "Enter the cheque number.", path: ["chequeNumber"] });
    if (hasValue(v.withholdingTaxAmount) && !v.withholdingTaxRateId) ctx.addIssue({ code: "custom", message: "Choose the withholding tax rate.", path: ["withholdingTaxRateId"] });
  });
export type PaymentInput = z.infer<typeof paymentSchema>;

export const applyUnappliedSchema = z.object({
  paymentId: z.string().min(1),
  allocations: z
    .array(z.object({ documentId: z.string().min(1), amount: optionalMoney("Amount") }))
    .min(1)
    .refine((a) => a.some((x) => hasValue(x.amount)), "Enter an amount against at least one document."),
});
export type ApplyUnappliedInput = z.infer<typeof applyUnappliedSchema>;

export const voidSchema = z.object({ id: z.string().min(1), reason: z.string().trim().min(3, "Say why, in a few words.").max(500) });

export const transferSchema = z
  .object({
    date: isoDate("Date"),
    fromBankAccountId: requiredId("From"),
    toBankAccountId: requiredId("To"),
    amount: positiveMoney("Amount"),
    fee: optionalMoney("Bank charges"),
    feeAccountId: optionalId(),
    reference: optionalText("Reference", 120),
    note: optionalText("Note", 1000),
  })
  .superRefine((v, ctx) => {
    if (v.fromBankAccountId && v.fromBankAccountId === v.toBankAccountId) ctx.addIssue({ code: "custom", message: "Choose two different accounts.", path: ["toBankAccountId"] });
    if (hasValue(v.fee) && !v.feeAccountId) ctx.addIssue({ code: "custom", message: "Choose where bank charges go.", path: ["feeAccountId"] });
  });
export type TransferInput = z.infer<typeof transferSchema>;

export const CHEQUE_STATUSES = ["PENDING", "DEPOSITED", "CLEARED", "BOUNCED", "CANCELLED"] as const;
export const chequeStatusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["DEPOSITED", "CLEARED", "BOUNCED", "CANCELLED"]),
  date: isoDate("Date"),
  reason: optionalText("Reason", 500),
});
export type ChequeStatusInput = z.infer<typeof chequeStatusSchema>;

export const startReconciliationSchema = z.object({
  bankAccountId: requiredId("Account"),
  statementDate: isoDate("Statement date"),
  statementBalance: signedMoney("Statement closing balance"),
});
export type StartReconciliationInput = z.infer<typeof startReconciliationSchema>;

export const toggleClearedSchema = z.object({ reconciliationId: z.string().min(1), transactionIds: z.array(z.string().min(1)).min(1).max(1000), cleared: z.boolean() });

export const statementImportSchema = z.object({
  bankAccountId: requiredId("Account"),
  rows: z
    .array(
      z.object({
        date: isoDate("Date"),
        description: z.string().trim().max(500),
        reference: z.string().trim().max(120),
        amount: signedMoney("Amount"),
      }),
    )
    .min(1, "The file has no rows.")
    .max(5000, "Import up to 5,000 rows at a time."),
});
export type StatementImportInput = z.infer<typeof statementImportSchema>;

export const matchStatementSchema = z.object({ statementLineId: z.string().min(1), transactionId: z.string().min(1) });

/** A statement line with nothing in the books: bank charges, interest, a direct debit. Signed: negative is money out. */
export const bankEntrySchema = z.object({
  bankAccountId: requiredId("Account"),
  statementLineId: z.string().trim(),
  date: isoDate("Date"),
  amount: signedMoney("Amount").refine(hasValue, "Enter an amount."),
  accountId: requiredId("Account"),
  description: optionalText("Description", 300),
});
export type BankEntryInput = z.infer<typeof bankEntrySchema>;
