import { z } from "zod";

import { isoDate, optionalIsoDate, optionalMoney, optionalText } from "./common";
import { fbrItemFields, fbrPartyFields } from "./fbr";

const DECIMAL = /^-?\d+(\.\d+)?$/;
const clean = (v: string) => v.replace(/,/g, "").trim();

export const documentLineSchema = z.object({
  /** The source line this was converted from (PLAN.md §7). */
  fromLineId: z.string().trim(),
  itemId: z.string().trim(),
  /** Ledger account for a line with no item. Required on purchases, optional on sales. */
  accountId: z.string().trim(),
  description: z.string().trim().max(1000, "Keep the description under 1000 characters."),
  quantity: z
    .string()
    .trim()
    .refine((v) => DECIMAL.test(clean(v)) && Number(clean(v)) > 0, "Enter a quantity above zero."),
  unitId: z.string().trim(),
  rate: optionalMoney("Rate"),
  discountType: z.enum(["PERCENT", "AMOUNT"]),
  discountValue: optionalMoney("Discount"),
  taxRateId: z.string().trim(),
  /** FBR details for a line with no item (D43); a line with an item uses the item's. */
  hsCode: fbrItemFields.hsCode,
  fbrUom: fbrItemFields.fbrUom,
  fbrSaleType: fbrItemFields.fbrSaleType,
});
export type DocumentLineInput = z.infer<typeof documentLineSchema>;

export const EMPTY_LINE: DocumentLineInput = { fromLineId: "", itemId: "", accountId: "", description: "", quantity: "1", unitId: "", rate: "", discountType: "PERCENT", discountValue: "", taxRateId: "", hsCode: "", fbrUom: "", fbrSaleType: "" };

/** A customer typed on the invoice instead of picked: saved as a customer when the invoice is saved. */
export const typedPartySchema = z.object({
  name: optionalText("Customer name", 160),
  ntn: optionalText("NTN or CNIC", 40),
  phone: optionalText("Phone", 40),
  address: optionalText("Address", 160),
  city: optionalText("City", 80),
  ...fbrPartyFields,
});
export type TypedPartyInput = z.infer<typeof typedPartySchema>;
export const EMPTY_TYPED_PARTY: TypedPartyInput = { name: "", ntn: "", phone: "", address: "", city: "", fbrProvince: "", fbrRegistrationType: "" };

export const PARTY_MODES = ["EXISTING", "TYPED"] as const;

export const documentSchema = z
  .object({
    id: z.string().trim(),
    type: z.string().min(1),
    fromDocumentId: z.string().trim(),
    /** Pick an existing customer, or type one in (sales only). */
    partyMode: z.enum(PARTY_MODES),
    partyId: z.string().trim(),
    typedParty: typedPartySchema,
    date: isoDate("Date"),
    dueDate: optionalIsoDate("Due date"),
    validUntil: optionalIsoDate("Valid until"),
    periodFrom: optionalIsoDate("Period from"),
    periodTo: optionalIsoDate("Period to"),
    reference: optionalText("Reference", 120),
    warehouseId: z.string().trim(),
    currency: z.string().trim().length(3, "Choose a currency."),
    exchangeRate: optionalMoney("Exchange rate"),
    notes: optionalText("Notes", 4000),
    internalNotes: optionalText("Internal notes", 4000),
    terms: optionalText("Terms", 4000),
    lines: z.array(documentLineSchema).min(1, "Add at least one line.").max(300, "A document can have up to 300 lines."),
    /** Approve straight after saving. */
    approve: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.partyMode === "EXISTING" && !v.partyId) ctx.addIssue({ code: "custom", message: "Choose who this document is for.", path: ["partyId"] });
    if (v.partyMode === "TYPED") {
      if (!v.typedParty.name) ctx.addIssue({ code: "custom", message: "Enter the customer's name.", path: ["typedParty", "name"] });
      const id = v.typedParty.ntn.replace(/[\s-]/g, "");
      if (id && !/^(\d{7}|\d{13})$/.test(id)) ctx.addIssue({ code: "custom", message: "Use a 7-digit NTN or 13-digit CNIC.", path: ["typedParty", "ntn"] });
      if (v.typedParty.fbrRegistrationType === "REGISTERED" && !id) ctx.addIssue({ code: "custom", message: "A registered buyer needs an NTN or CNIC.", path: ["typedParty", "ntn"] });
    }
    if (v.dueDate && v.dueDate < v.date) ctx.addIssue({ code: "custom", message: "The due date cannot be before the document date.", path: ["dueDate"] });
    if (v.validUntil && v.validUntil < v.date) ctx.addIssue({ code: "custom", message: "Valid until cannot be before the document date.", path: ["validUntil"] });
    if (v.periodFrom && v.periodTo && v.periodTo < v.periodFrom) ctx.addIssue({ code: "custom", message: "The period ends before it starts.", path: ["periodTo"] });
    v.lines.forEach((l, i) => {
      if (!l.itemId && !l.description) ctx.addIssue({ code: "custom", message: "Choose an item or describe the line.", path: ["lines", i, "description"] });
      if (l.discountType === "PERCENT" && l.discountValue && Number(clean(l.discountValue)) > 100) {
        ctx.addIssue({ code: "custom", message: "A discount cannot exceed 100%.", path: ["lines", i, "discountValue"] });
      }
    });
  });
export type DocumentInput = z.infer<typeof documentSchema>;

export const voidDocumentSchema = z.object({ id: z.string().min(1), reason: z.string().trim().min(3, "Say why, in a few words.").max(500) });

export const applyCreditSchema = z.object({
  /** The credit: a refund invoice or an advance invoice. */
  sourceId: z.string().min(1),
  date: isoDate("Date"),
  allocations: z
    .array(z.object({ documentId: z.string().min(1), amount: optionalMoney("Amount") }))
    .min(1)
    .refine((a) => a.some((x) => /[1-9]/.test(x.amount)), "Enter an amount against at least one invoice."),
});
export type ApplyCreditInput = z.infer<typeof applyCreditSchema>;

export const EMAIL_LIST = /^\s*[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+(\s*[,;]\s*[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+)*\s*$/;

export const sendDocumentSchema = z.object({
  id: z.string().min(1),
  to: z.string().trim().regex(EMAIL_LIST, "Enter one or more email addresses, separated by commas."),
  cc: z.string().trim().refine((v) => v === "" || EMAIL_LIST.test(v), "Enter email addresses separated by commas."),
  subject: z.string().trim().min(1, "Enter a subject.").max(200),
  message: z.string().trim().max(4000),
});
export type SendDocumentInput = z.infer<typeof sendDocumentSchema>;
