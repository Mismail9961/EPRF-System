/**
 * Behaviour of each document type (PLAN.md §7, D1). One engine serves all
 * sixteen; this table is what makes an invoice an invoice. Shared by the
 * form, the server and the pages, so it holds no server-only imports.
 */
import type { DocumentType } from "@/generated/prisma/enums";

export type Direction = "SALES" | "PURCHASE";

/** Which per-line counter on the source a conversion consumes. */
export type Measure = "qtyInvoiced" | "qtyDelivered" | "qtyReturned";

/**
 * How a conversion carries the source: consuming a counter, copying the lines
 * without limit (arrears re-bill the same lines), or the header only (an
 * advance asks for an amount, not goods).
 */
export type ConversionMode = Measure | "copy" | "header";

export interface DocTypeConfig {
  type: DocumentType;
  direction: Direction;
  slug: string;
  one: string;
  many: string;
  /** One line under the page title. */
  blurb: string;
  /** Approving writes a journal entry. */
  posts: boolean;
  /** Stock moves when approved: out to the customer, or back in. */
  stock: "out" | "in" | null;
  /** The document is an amount the customer owes (open item for aging/payments). */
  receivable: boolean;
  /** The document is a credit the customer can use against invoices. */
  credit: boolean;
  dueDate: boolean;
  validUntil: boolean;
  /** Arrears: the back-dated period the charge covers (D7). */
  period: boolean;
  /** Lines carry prices and tax. Delivery notes carry quantities only. */
  priced: boolean;
  tax: boolean;
  /** Every line must be an item (delivery notes move stock). */
  itemsOnly: boolean;
  /** Types this one converts into, and the source counter each consumes. */
  targets: Partial<Record<DocumentType, ConversionMode>>;
  /** Source fully consumed on this counter → COMPLETED. Null: status follows settlement. */
  completesOn: Measure | null;
  completedLabel: string;
}

const base = {
  posts: true,
  stock: null,
  receivable: false,
  credit: false,
  dueDate: false,
  validUntil: false,
  period: false,
  priced: true,
  tax: true,
  itemsOnly: false,
  targets: {},
  completesOn: null,
  completedLabel: "Completed",
} as const;

export const SALES_TYPES: Record<string, DocTypeConfig> = {
  QUOTATION: {
    ...base,
    type: "QUOTATION",
    direction: "SALES",
    slug: "quotation",
    one: "Quotation",
    many: "Quotations",
    blurb: "Prices you offer a customer. Accepted quotations convert into orders or invoices.",
    posts: false,
    validUntil: true,
    targets: { SALE_ORDER: "qtyInvoiced", INVOICE: "qtyInvoiced" },
    completesOn: "qtyInvoiced",
    completedLabel: "Converted",
  },
  SALE_ORDER: {
    ...base,
    type: "SALE_ORDER",
    direction: "SALES",
    slug: "sale-order",
    one: "Sale order",
    many: "Sale orders",
    blurb: "What a customer has ordered. Deliver it and invoice it, in full or in parts.",
    posts: false,
    dueDate: true,
    targets: { DELIVERY_NOTE: "qtyDelivered", INVOICE: "qtyInvoiced", ADVANCE_INVOICE: "header" },
    completesOn: "qtyInvoiced",
    completedLabel: "Invoiced",
  },
  DELIVERY_NOTE: {
    ...base,
    type: "DELIVERY_NOTE",
    direction: "SALES",
    slug: "delivery-note",
    one: "Delivery note",
    many: "Delivery notes",
    blurb: "Goods sent to a customer. Takes stock out at average cost.",
    stock: "out",
    priced: false,
    tax: false,
    itemsOnly: true,
    targets: { INVOICE: "qtyInvoiced", RETURN_DELIVERY_NOTE: "qtyReturned" },
    completesOn: "qtyInvoiced",
    completedLabel: "Invoiced",
  },
  RETURN_DELIVERY_NOTE: {
    ...base,
    type: "RETURN_DELIVERY_NOTE",
    direction: "SALES",
    slug: "return-delivery-note",
    one: "Return delivery note",
    many: "Return delivery notes",
    blurb: "Goods a customer sends back. Puts stock back at the cost it left at.",
    stock: "in",
    priced: false,
    tax: false,
    itemsOnly: true,
  },
  INVOICE: {
    ...base,
    type: "INVOICE",
    direction: "SALES",
    slug: "invoice",
    one: "Invoice",
    many: "Invoices",
    blurb: "What a customer owes you. Approving posts the sale, the tax and, for undelivered stock, the cost.",
    stock: "out",
    receivable: true,
    dueDate: true,
    targets: { REFUND_INVOICE: "qtyReturned", ARREARS_INVOICE: "copy" },
  },
  ADVANCE_INVOICE: {
    ...base,
    type: "ADVANCE_INVOICE",
    direction: "SALES",
    slug: "advance-invoice",
    one: "Advance invoice",
    many: "Advance invoices",
    blurb: "A deposit asked for before delivery. Held as a customer advance until applied to an invoice.",
    receivable: true,
    dueDate: true,
    tax: false,
  },
  ARREARS_INVOICE: {
    ...base,
    type: "ARREARS_INVOICE",
    direction: "SALES",
    slug: "arrears-invoice",
    one: "Arrears invoice",
    many: "Arrears invoices",
    blurb: "A back-dated charge for an earlier period, such as a price revision.",
    receivable: true,
    dueDate: true,
    period: true,
  },
  REFUND_INVOICE: {
    ...base,
    type: "REFUND_INVOICE",
    direction: "SALES",
    slug: "refund-invoice",
    one: "Refund invoice",
    many: "Refund invoices",
    blurb: "A credit note: reverses a sale and its tax, then applies to invoices or is refunded.",
    credit: true,
  },
};

export const DOC_TYPES: Record<string, DocTypeConfig> = { ...SALES_TYPES };

export function configForSlug(direction: Direction, slug: string): DocTypeConfig | null {
  const c = Object.values(DOC_TYPES).find((t) => t.slug === slug && t.direction === direction);
  return c ?? null;
}

export const isMeasure = (m: ConversionMode | undefined): m is Measure => m === "qtyInvoiced" || m === "qtyDelivered" || m === "qtyReturned";

export function configFor(type: string): DocTypeConfig {
  const c = DOC_TYPES[type];
  if (!c) throw new Error(`Unknown document type ${type}`);
  return c;
}

export const docBasePath = (c: DocTypeConfig) => `/${c.direction === "SALES" ? "sales" : "purchase"}/${c.slug}`;

/** Status words as a customer-facing reader would expect them. */
export function statusLabel(c: DocTypeConfig, status: string): string {
  if (status === "COMPLETED") return c.completedLabel;
  if (status === "APPROVED") return c.posts ? (c.receivable || c.credit ? "Open" : "Posted") : c.type === "QUOTATION" ? "Accepted" : "Confirmed";
  if (status === "PARTIAL") return c.completesOn ? `Part ${c.completedLabel.toLowerCase()}` : "Part paid";
  if (status === "PAID") return c.credit ? "Used" : "Paid";
  return status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");
}
