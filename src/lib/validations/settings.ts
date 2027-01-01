import { z } from "zod";

import { CURRENCY_CODES } from "@/lib/countries";
import { DATE_FORMATS } from "@/lib/dates";
import { ROLES } from "@/lib/permissions";

import {
  isoDate,
  optionalEmail,
  optionalText,
  positiveMoney,
  requiredText,
} from "./common";
import { fbrTaxId, ntnOrCnicField, strnField, taxIdDigits } from "./tax-ids";

export const companyProfileSchema = z.object({
  name: requiredText("Company name", 120),
  legalName: optionalText("Legal name", 160),
  /** The company's own NTN, or the owner's CNIC for a sole proprietor. Sent to FBR on every invoice. */
  ntn: ntnOrCnicField(),
  strn: strnField(),
  addressLine1: optionalText("Address", 160),
  addressLine2: optionalText("Address line 2", 160),
  city: optionalText("City", 80),
  state: optionalText("Province", 80),
  postalCode: optionalText("Postal code", 20),
  phone: optionalText("Phone", 40),
  email: optionalEmail(),
  website: optionalText("Website", 160),
  logo: optionalText("Logo", 500),
}).superRefine((v, ctx) => {
  if (v.strn && !v.ntn) ctx.addIssue({ code: "custom", message: "A sales-tax registered company has an NTN too. Enter it.", path: ["ntn"] });
  const ntn = fbrTaxId(v.ntn);
  const strn = taxIdDigits(v.strn);
  if (strn.length === 7 && ntn && strn !== ntn) ctx.addIssue({ code: "custom", message: "A 7-digit STRN is the NTN itself, and this one does not match the NTN.", path: ["strn"] });
});
export type CompanyProfileInput = z.infer<typeof companyProfileSchema>;

const DATE_FORMAT_VALUES = DATE_FORMATS.map((f) => f.value) as [string, ...string[]];

export const preferencesSchema = z.object({
  baseCurrency: z.enum(CURRENCY_CODES as [string, ...string[]], { message: "Choose a currency." }),
  timezone: requiredText("Time zone", 60),
  dateFormat: z.enum(DATE_FORMAT_VALUES, { message: "Choose a date format." }),
  numberFormat: z.enum(["1,234.56", "1.234,56", "1 234.56"], { message: "Choose a number format." }),
  decimalPlaces: z.enum(["0", "2", "3"], { message: "Choose decimal places." }),
  fiscalYearStartMonth: z.enum(
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
    { message: "Choose a month." },
  ),
});
export type PreferencesInput = z.infer<typeof preferencesSchema>;

export const pdfSettingsSchema = z.object({
  pdfAccentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #0f766e."),
  pdfFooter: optionalText("Footer", 300),
  defaultSalesTerms: optionalText("Sales terms", 2000),
  defaultPurchaseTerms: optionalText("Purchase terms", 2000),
});
export type PdfSettingsInput = z.infer<typeof pdfSettingsSchema>;

export const exchangeRateSchema = z
  .object({
    fromCurrency: z.enum(CURRENCY_CODES as [string, ...string[]], { message: "Choose a currency." }),
    toCurrency: z.enum(CURRENCY_CODES as [string, ...string[]], { message: "Choose a currency." }),
    rate: positiveMoney("Rate"),
    date: isoDate(),
  })
  .refine((v) => v.fromCurrency !== v.toCurrency, {
    message: "Choose two different currencies.",
    path: ["toCurrency"],
  });
export type ExchangeRateInput = z.infer<typeof exchangeRateSchema>;

export const fiscalYearSchema = z
  .object({
    name: requiredText("Name", 40),
    startDate: isoDate("Start date"),
    endDate: isoDate("End date"),
  })
  .refine((v) => v.endDate > v.startDate, { message: "End date must be after the start date.", path: ["endDate"] });
export type FiscalYearInput = z.infer<typeof fiscalYearSchema>;

export const periodLockSchema = z.object({
  lockedThrough: isoDate("Lock date"),
  note: optionalText("Note", 300),
});
export type PeriodLockInput = z.infer<typeof periodLockSchema>;

export const numberSeriesSchema = z.object({
  id: z.string().min(1),
  prefix: z.string().trim().max(12, "Keep the prefix to 12 characters.").regex(/^[A-Za-z0-9\-/_.]*$/, "Use letters, numbers and - / _ . only."),
  nextNumber: z.string().trim().regex(/^\d{1,9}$/, "Enter a whole number.").refine((v) => Number(v) >= 1, "Start from 1 or more."),
  padding: z.enum(["1", "2", "3", "4", "5", "6"], { message: "Choose a width." }),
  resetPolicy: z.enum(["NEVER", "YEARLY", "MONTHLY"]),
});
export type NumberSeriesInput = z.infer<typeof numberSeriesSchema>;

const ASSIGNABLE = ROLES as unknown as [string, ...string[]];

export const inviteSchema = z.object({
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  role: z.enum(ASSIGNABLE, { message: "Choose a role." }),
});
export type InviteInput = z.infer<typeof inviteSchema>;

export const memberRoleSchema = z.object({
  memberId: z.string().min(1),
  role: z.enum(ASSIGNABLE, { message: "Choose a role." }),
});
export type MemberRoleInput = z.infer<typeof memberRoleSchema>;

export const testEmailSchema = z.object({ to: z.email("Enter a valid email address.").trim() });
