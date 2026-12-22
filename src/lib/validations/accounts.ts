import { z } from "zod";

import { D, isZero, sum } from "@/lib/money";

import { isoDate, optionalId, optionalMoney, optionalText, requiredId, requiredText } from "./common";

export const ACCOUNT_TYPES = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;

/** Which sub-types belong to which type: the form only offers matching pairs. */
export const SUBTYPES_BY_TYPE = {
  ASSET: ["CURRENT_ASSET", "BANK", "CASH", "ACCOUNTS_RECEIVABLE", "INVENTORY", "FIXED_ASSET", "OTHER_ASSET"],
  LIABILITY: ["CURRENT_LIABILITY", "ACCOUNTS_PAYABLE", "TAX_LIABILITY", "LONG_TERM_LIABILITY", "OTHER_LIABILITY"],
  EQUITY: ["EQUITY", "RETAINED_EARNINGS"],
  INCOME: ["SALES", "OTHER_INCOME"],
  EXPENSE: ["COST_OF_GOODS_SOLD", "OPERATING_EXPENSE", "PAYROLL_EXPENSE", "OTHER_EXPENSE"],
} as const;

export type AccountTypeValue = (typeof ACCOUNT_TYPES)[number];
const ALL_SUBTYPES = Object.values(SUBTYPES_BY_TYPE).flat() as [string, ...string[]];

export const accountSchema = z
  .object({
    id: z.string().trim(),
    code: z.string().trim().min(1, "Code is required.").max(20, "Keep the code to 20 characters.").regex(/^[0-9A-Za-z.-]+$/, "Use digits, letters, dots and hyphens."),
    name: requiredText("Name", 120),
    type: z.enum(ACCOUNT_TYPES, { message: "Choose a type." }),
    subType: z.enum(ALL_SUBTYPES, { message: "Choose a detail type." }),
    parentId: optionalId(),
    description: optionalText("Description", 500),
  })
  .refine((v) => (SUBTYPES_BY_TYPE[v.type] as readonly string[]).includes(v.subType), {
    message: "This detail type does not belong to the chosen account type.",
    path: ["subType"],
  });
export type AccountInput = z.infer<typeof accountSchema>;

const journalLine = z.object({
  accountId: requiredId("Account"),
  description: optionalText("Description", 300),
  debit: optionalMoney("Debit"),
  credit: optionalMoney("Credit"),
  partyId: optionalId(),
});

const clean = (v: string) => (v ?? "").replace(/,/g, "").trim() || "0";

export const journalSchema = z
  .object({
    date: isoDate(),
    memo: optionalText("Memo", 500),
    lines: z.array(journalLine).min(2, "A journal needs at least two lines.").max(200),
  })
  .superRefine((v, ctx) => {
    v.lines.forEach((l, i) => {
      const dr = D(clean(l.debit));
      const cr = D(clean(l.credit));
      if (!isZero(dr) && !isZero(cr)) {
        ctx.addIssue({ code: "custom", message: "Enter a debit or a credit, not both.", path: ["lines", i, "credit"] });
      } else if (isZero(dr) && isZero(cr)) {
        ctx.addIssue({ code: "custom", message: "Enter an amount.", path: ["lines", i, "debit"] });
      }
    });
    const debits = sum(v.lines.map((l) => clean(l.debit)));
    const credits = sum(v.lines.map((l) => clean(l.credit)));
    if (!debits.toDecimalPlaces(4).equals(credits.toDecimalPlaces(4))) {
      ctx.addIssue({
        code: "custom",
        message: `Debits (${debits.toFixed(2)}) and credits (${credits.toFixed(2)}) must be equal.`,
        path: ["lines"],
      });
    }
  });
export type JournalInput = z.infer<typeof journalSchema>;

/**
 * Opening balances: one amount per account on the conversion date. The
 * difference between debits and credits goes to Opening Balance Equity, as in
 * QuickBooks and Xero.
 */
export const openingBalancesSchema = z.object({
  date: isoDate("Conversion date"),
  lines: z
    .array(z.object({ accountId: requiredId("Account"), debit: optionalMoney("Debit"), credit: optionalMoney("Credit") }))
    .max(500),
});
export type OpeningBalancesInput = z.infer<typeof openingBalancesSchema>;

export const reverseJournalSchema = z.object({
  id: requiredId(),
  date: isoDate("Reversal date"),
  reason: requiredText("Reason", 300),
});
