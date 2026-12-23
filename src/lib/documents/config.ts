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

/*
 * Purchase mirrors sales (D24). `receivable` means "an open item we settle by
 * payment" (a bill we owe), `credit` a debit note we can use against bills.
 */
export const PURCHASE_TYPES: Record<string, DocTypeConfig> = {
  PURCHASE_REQUISITION: {
    ...base,
    type: "PURCHASE_REQUISITION",
    direction: "PURCHASE",
    slug: "purchase-requisition",
    one: "Purchase requisition",
    many: "Purchase requisitions",
    blurb: "An internal request to buy. Someone with approval rights approves it before it becomes an order.",
    posts: false,
    tax: false,
    dueDate: true,
    targets: { PURCHASE_ORDER: "qtyInvoiced" },
    completesOn: "qtyInvoiced",
    completedLabel: "Ordered",
  },
  PURCHASE_ORDER: {
    ...base,
    type: "PURCHASE_ORDER",
    direction: "PURCHASE",
    slug: "purchase-order",
    one: "Purchase order",
    many: "Purchase orders",
    blurb: "What you have ordered from a supplier. Receive it and bill it, in full or in parts.",
    posts: false,
    dueDate: true,
    targets: { GOODS_RECEIVED_NOTE: "qtyDelivered", BILL: "qtyInvoiced", ADVANCE_BILL: "header" },
    completesOn: "qtyInvoiced",
    completedLabel: "Billed",
  },
  GOODS_RECEIVED_NOTE: {
    ...base,
    type: "GOODS_RECEIVED_NOTE",
    direction: "PURCHASE",
    slug: "goods-received-note",
    one: "Goods received note",
    many: "Goods received notes",
    blurb: "Goods arrived from a supplier. Adds stock at the order price and holds it in Goods Received Not Invoiced until the bill.",
    stock: "in",
    tax: false,
    itemsOnly: true,
    targets: { BILL: "qtyInvoiced", RETURN_GOODS_RECEIVED_NOTE: "qtyReturned" },
    completesOn: "qtyInvoiced",
    completedLabel: "Billed",
  },
  RETURN_GOODS_RECEIVED_NOTE: {
    ...base,
    type: "RETURN_GOODS_RECEIVED_NOTE",
    direction: "PURCHASE",
    slug: "return-goods-received-note",
    one: "Return goods received note",
    many: "Return goods received notes",
    blurb: "Goods sent back to a supplier. Takes stock out at average cost and clears Goods Received Not Invoiced; pair it with a refund bill.",
    stock: "out",
    priced: false,
    tax: false,
    itemsOnly: true,
  },
  BILL: {
    ...base,
    type: "BILL",
    direction: "PURCHASE",
    slug: "bill",
    one: "Bill",
    many: "Bills",
    blurb: "What you owe a supplier. Approving posts the cost, the input tax and, for stock not yet received, the stock.",
    stock: "in",
    receivable: true,
    dueDate: true,
    targets: { REFUND_BILL: "qtyReturned", ARREARS_BILL: "copy" },
  },
  ADVANCE_BILL: {
    ...base,
    type: "ADVANCE_BILL",
    direction: "PURCHASE",
    slug: "advance-bill",
    one: "Advance bill",
    many: "Advance bills",
    blurb: "A deposit a supplier asks for before delivery. Held as a supplier advance until applied to a bill.",
    receivable: true,
    dueDate: true,
    tax: false,
  },
  ARREARS_BILL: {
    ...base,
    type: "ARREARS_BILL",
    direction: "PURCHASE",
    slug: "arrears-bill",
    one: "Arrears bill",
    many: "Arrears bills",
    blurb: "A back-dated supplier charge for an earlier period, such as a price revision.",
    receivable: true,
    dueDate: true,
    period: true,
  },
  REFUND_BILL: {
    ...base,
    type: "REFUND_BILL",
    direction: "PURCHASE",
    slug: "refund-bill",
    one: "Refund bill",
    many: "Refund bills",
    blurb: "A debit note: reverses a purchase and its tax, then applies to bills or is refunded by the supplier.",
    credit: true,
  },
};

export const DOC_TYPES: Record<string, DocTypeConfig> = { ...SALES_TYPES, ...PURCHASE_TYPES };

/** Sales and purchase counterparts, for logic that mirrors across directions. */
export const MIRROR = {
  SALES: { order: "SALE_ORDER", receipt: "DELIVERY_NOTE", bill: "INVOICE", refund: "REFUND_INVOICE", advance: "ADVANCE_INVOICE", arrears: "ARREARS_INVOICE" },
  PURCHASE: { order: "PURCHASE_ORDER", receipt: "GOODS_RECEIVED_NOTE", bill: "BILL", refund: "REFUND_BILL", advance: "ADVANCE_BILL", arrears: "ARREARS_BILL" },
} as const;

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
  if (status === "PENDING_APPROVAL") return "Awaiting approval";
  return status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");
}
