import { D, type Numericish } from "@/lib/money";
import { fbrTaxId } from "@/lib/validations/tax-ids";

import { FBR_DEFAULT_SALE_TYPE, FBR_INVOICE_TYPES, type FbrDocumentType, type FbrEnvironmentName } from "./constants";

/**
 * Builds the PRAL DI v1.12 invoice payload from a Ledgerly document, and
 * checks locally what FBR would refuse (guide §6.2 step 1) so the user hears
 * about a missing HS code before a round trip to FBR.
 *
 * Pure: everything arrives as plain values, so it is unit-tested directly.
 * Amounts stay decimals up to the last step; `serializeFbrPayload` writes
 * them into the JSON text as numbers without ever making a JS number.
 */

export interface FbrProblem {
  /** "Seller", "Buyer", "Invoice", or "Line 3". */
  item: string;
  code?: string;
  message: string;
}

export interface FbrPartyInput {
  ntnCnic: string | null;
  name: string;
  province: string | null;
  address: string;
}

export interface FbrBuyerInput extends FbrPartyInput {
  registrationType: "REGISTERED" | "UNREGISTERED" | null;
}

export interface FbrLineInput {
  lineNo: number;
  description: string;
  quantity: Numericish;
  /** Value of the line after discount, before tax. */
  net: Numericish;
  taxAmount: Numericish;
  discountAmount: Numericish;
  /** The line's sales tax rate in percent, or null when the line has none. */
  taxPercent: Numericish | null;
  hsCode: string | null;
  uom: string | null;
  saleType: string | null;
  sroScheduleNo: string | null;
  sroItemSerialNo: string | null;
  /** Printed retail price per unit (Third Schedule goods). */
  retailPrice: Numericish | null;
}

export interface FbrInvoiceInput {
  type: FbrDocumentType;
  /** yyyy-MM-dd */
  date: string;
  currency: string;
  environment: FbrEnvironmentName;
  scenarioId: string | null;
  /** The original FBR invoice number, for a debit note. */
  refInvoiceNumber: string | null;
  seller: FbrPartyInput;
  buyer: FbrBuyerInput;
  lines: FbrLineInput[];
}

/** A decimal that must reach the JSON as a bare number. */
export class FbrNumber {
  constructor(readonly value: string) {}
  toJSON(): string {
    return `\u0000N:${this.value}\u0000`;
  }
}

const num = (v: Numericish, dp: number) => new FbrNumber(D(v).toDecimalPlaces(dp).toFixed(dp));

export interface FbrItemPayload {
  hsCode: string;
  productDescription: string;
  rate: string;
  uoM: string;
  quantity: FbrNumber;
  totalValues: FbrNumber;
  valueSalesExcludingST: FbrNumber;
  fixedNotifiedValueOrRetailPrice: FbrNumber;
  salesTaxApplicable: FbrNumber;
  salesTaxWithheldAtSource: FbrNumber;
  extraTax: string;
  furtherTax: FbrNumber;
  sroScheduleNo: string;
  fedPayable: FbrNumber;
  discount: FbrNumber;
  saleType: string;
  sroItemSerialNo: string;
}

export interface FbrInvoicePayload {
  invoiceType: string;
  invoiceDate: string;
  sellerNTNCNIC: string;
  sellerBusinessName: string;
  sellerProvince: string;
  sellerAddress: string;
  buyerNTNCNIC: string;
  buyerBusinessName: string;
  buyerProvince: string;
  buyerAddress: string;
  buyerRegistrationType: string;
  invoiceRefNo: string;
  scenarioId?: string;
  items: FbrItemPayload[];
}

/** NTN (7 digits) or CNIC (13 digits) as FBR takes it: dashes and spaces out, an NTN's check digit dropped. */
export function normaliseNtnCnic(value: string | null | undefined): string {
  return fbrTaxId(value);
}

export const isNtnOrCnic = (value: string) => /^(\d{7}|\d{13})$/.test(value);
export const isHsCode = (value: string) => /^\d{4}\.\d{4}$/.test(value);
export const isScenarioId = (value: string) => /^SN\d{3}$/.test(value);

/** "18%" from 18.0000; FBR names exempt supplies "Exempt". */
export function fbrRateLabel(percent: Numericish, saleType: string): string {
  const p = D(percent);
  if (p.isZero() && /exempt/i.test(saleType)) return "Exempt";
  return `${p.toDecimalPlaces(2).toString()}%`;
}

function checkParty(label: "Seller" | "Buyer", p: FbrPartyInput, problems: FbrProblem[]) {
  if (!p.name.trim()) problems.push({ item: label, message: `${label} name is missing.` });
  if (!p.province?.trim()) problems.push({ item: label, message: label === "Seller" ? "Choose the company's province in Settings → FBR Digital Invoicing." : "Choose the customer's province in its FBR details." });
  if (!p.address.trim()) problems.push({ item: label, message: label === "Seller" ? "Add the company address in Settings → Company profile." : "Add the customer's billing address." });
}

export function buildFbrInvoice(input: FbrInvoiceInput): { ok: true; payload: FbrInvoicePayload } | { ok: false; problems: FbrProblem[] } {
  const problems: FbrProblem[] = [];

  if (input.currency !== "PKR") problems.push({ item: "Invoice", message: "FBR Digital Invoicing covers local sales in PKR. This document is in " + input.currency + "." });
  if (input.lines.length === 0) problems.push({ item: "Invoice", message: "Add at least one line." });

  const sellerId = normaliseNtnCnic(input.seller.ntnCnic);
  if (!isNtnOrCnic(sellerId)) problems.push({ item: "Seller", message: "The company NTN must be 7 digits (or a 13-digit CNIC). Set it in Settings → Company profile." });
  checkParty("Seller", input.seller, problems);

  const buyerId = normaliseNtnCnic(input.buyer.ntnCnic);
  checkParty("Buyer", input.buyer, problems);
  if (!input.buyer.registrationType) problems.push({ item: "Buyer", message: "Say whether the customer is registered or unregistered for sales tax, in its FBR details." });
  if (input.buyer.registrationType === "REGISTERED" && !isNtnOrCnic(buyerId)) problems.push({ item: "Buyer", message: "A registered customer needs a 7-digit NTN or 13-digit CNIC." });
  if (input.buyer.registrationType === "UNREGISTERED" && buyerId && !isNtnOrCnic(buyerId)) problems.push({ item: "Buyer", message: "The customer's NTN/CNIC must be 7 or 13 digits, or left blank." });

  if (input.type === "REFUND_INVOICE" && !input.refInvoiceNumber) {
    problems.push({ item: "Invoice", message: "A credit note is reported to FBR against the original invoice. Make it from an invoice FBR has accepted." });
  }
  if (input.environment === "SANDBOX" && !(input.scenarioId && isScenarioId(input.scenarioId))) {
    problems.push({ item: "Invoice", message: "Choose the sandbox scenario (SN001 onward) this test invoice is for." });
  }

  const items: FbrItemPayload[] = [];
  for (const l of input.lines) {
    const item = `Line ${l.lineNo}`;
    const hsCode = (l.hsCode ?? "").trim();
    const uom = (l.uom ?? "").trim();
    const saleType = (l.saleType ?? "").trim() || FBR_DEFAULT_SALE_TYPE;
    if (!isHsCode(hsCode)) problems.push({ item, message: hsCode ? `HS code ${hsCode} should look like 0101.2100.` : "Give the item an HS code in its FBR details, or pick an item that has one." });
    if (!uom) problems.push({ item, message: "Give the item its FBR unit of measure in its FBR details." });
    if (l.taxPercent === null) problems.push({ item, message: "Give the line a sales tax rate (a 0% rate for zero-rated or exempt supplies)." });
    if (!D(l.quantity).greaterThan(0)) problems.push({ item, message: "Quantity must be above zero." });

    const net = D(l.net);
    const tax = D(l.taxAmount);
    items.push({
      hsCode,
      productDescription: l.description.split("\n")[0]!.trim(),
      rate: l.taxPercent === null ? "" : fbrRateLabel(l.taxPercent, saleType),
      uoM: uom,
      quantity: num(l.quantity, 4),
      totalValues: num(net.plus(tax), 2),
      valueSalesExcludingST: num(net, 2),
      fixedNotifiedValueOrRetailPrice: num(l.retailPrice === null ? 0 : D(l.retailPrice).times(D(l.quantity)), 2),
      salesTaxApplicable: num(tax, 2),
      salesTaxWithheldAtSource: num(0, 2),
      extraTax: "",
      furtherTax: num(0, 2),
      sroScheduleNo: (l.sroScheduleNo ?? "").trim(),
      fedPayable: num(0, 2),
      discount: num(l.discountAmount, 2),
      saleType,
      sroItemSerialNo: (l.sroItemSerialNo ?? "").trim(),
    });
  }

  if (problems.length > 0) return { ok: false, problems };

  return {
    ok: true,
    payload: {
      invoiceType: FBR_INVOICE_TYPES[input.type],
      invoiceDate: input.date,
      sellerNTNCNIC: sellerId,
      sellerBusinessName: input.seller.name.trim(),
      sellerProvince: input.seller.province!.trim(),
      sellerAddress: input.seller.address.trim(),
      buyerNTNCNIC: buyerId,
      buyerBusinessName: input.buyer.name.trim(),
      buyerProvince: input.buyer.province!.trim(),
      buyerAddress: input.buyer.address.trim(),
      buyerRegistrationType: input.buyer.registrationType === "REGISTERED" ? "Registered" : "Unregistered",
      invoiceRefNo: input.type === "REFUND_INVOICE" ? input.refInvoiceNumber! : "",
      ...(input.environment === "SANDBOX" ? { scenarioId: input.scenarioId! } : {}),
      items,
    },
  };
}

/** The exact JSON text to post: decimals as bare numbers, never through a JS number. */
export function serializeFbrPayload(payload: FbrInvoicePayload): string {
  return JSON.stringify(payload).replace(/"\\u0000N:(-?\d+(?:\.\d+)?)\\u0000"/g, "$1");
}
