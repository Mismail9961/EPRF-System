import { z } from "zod";

import { CURRENCY_CODES } from "@/lib/countries";

import { fbrPartyFields } from "./fbr";
import { ntnOrCnicField, strnField } from "./tax-ids";
import { optionalEmail, optionalId, optionalIsoDate, optionalMoney, optionalText, requiredText } from "./common";

export const addressSchema = z.object({
  line1: optionalText("Address", 160),
  line2: optionalText("Address line 2", 160),
  city: optionalText("City", 80),
  state: optionalText("Province", 80),
  postalCode: optionalText("Postal code", 20),
  country: optionalText("Country", 60),
});
export type Address = z.infer<typeof addressSchema>;
export const EMPTY_ADDRESS: Address = { line1: "", line2: "", city: "", state: "", postalCode: "", country: "" };

/** Read an address out of the Json column, tolerating older or partial shapes. */
export function readAddress(value: unknown): Address {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const s = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  return { line1: s("line1"), line2: s("line2"), city: s("city"), state: s("state"), postalCode: s("postalCode"), country: s("country") };
}

export function formatAddress(a: Address): string {
  return [a.line1, a.line2, [a.city, a.state, a.postalCode].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ");
}

export const PARTY_KINDS = ["CUSTOMER", "SUPPLIER"] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];

export const partySchema = z
  .object({
    id: z.string().trim(),
    kind: z.enum(PARTY_KINDS),
    /** Also a supplier (for a customer) or also a customer (for a supplier). */
    alsoOther: z.boolean(),
    code: optionalText("Code", 30),
    name: requiredText("Name", 160),
    displayName: optionalText("Display name", 160),
    email: optionalEmail(),
    phone: optionalText("Phone", 40),
    mobile: optionalText("Mobile", 40),
    website: optionalText("Website", 160),
    ntn: ntnOrCnicField(),
    strn: strnField(),
    billingAddress: addressSchema,
    shippingSame: z.boolean(),
    shippingAddress: addressSchema,
    paymentTermId: optionalId(),
    creditLimit: optionalMoney("Credit limit"),
    currency: z.string().trim().refine((v) => v === "" || (CURRENCY_CODES as string[]).includes(v), "Choose a currency."),
    openingBalance: optionalMoney("Opening balance"),
    openingBalanceDate: optionalIsoDate("Opening balance date"),
    notes: optionalText("Notes", 5000),
    ...fbrPartyFields,
  })
  .refine((v) => !/[1-9]/.test(v.openingBalance) || v.openingBalanceDate !== "", {
    message: "Give the date the opening balance is as at.",
    path: ["openingBalanceDate"],
  })
  .superRefine((v, ctx) => {
    if (v.strn && !v.ntn) ctx.addIssue({ code: "custom", message: "Anyone with an STRN has an NTN (or CNIC) too. Enter it.", path: ["ntn"] });
    if (v.fbrRegistrationType === "REGISTERED" && !v.ntn) ctx.addIssue({ code: "custom", message: "A registered buyer needs an NTN or CNIC; FBR rejects the invoice without one.", path: ["ntn"] });
    if (v.fbrRegistrationType === "UNREGISTERED" && v.strn) {
      ctx.addIssue({ code: "custom", message: "This party has an STRN, so they are registered for sales tax. Choose Registered, or clear the STRN.", path: ["fbrRegistrationType"] });
    }
  });
export type PartyInput = z.infer<typeof partySchema>;

export const partyNotesSchema = z.object({ id: z.string().min(1), notes: optionalText("Notes", 5000) });

/** One schema per action, so a create endpoint cannot update and vice versa. */
const forAction = (kind: PartyKind, mode: "create" | "update") =>
  partySchema.refine((v) => v.kind === kind && (mode === "create" ? v.id === "" : v.id !== ""), {
    message: "This form cannot be used for that record.",
    path: ["name"],
  });
export const createCustomerSchema = forAction("CUSTOMER", "create");
export const updateCustomerSchema = forAction("CUSTOMER", "update");
export const createSupplierSchema = forAction("SUPPLIER", "create");
export const updateSupplierSchema = forAction("SUPPLIER", "update");
