/**
 * FBR Digital Invoicing through PRAL, DI API v1.12 (PLAN.md D43).
 *
 * Everything here is fixed by FBR/PRAL and is the same for every company.
 * Reference lists that FBR can change (units, HS codes, sale types) are
 * fetched from PRAL into `FbrReference`; the lists below are only what the
 * forms offer before a company has synced them.
 */

export const FBR_ENVIRONMENTS = ["SANDBOX", "PRODUCTION"] as const;
export type FbrEnvironmentName = (typeof FBR_ENVIRONMENTS)[number];

export const FBR_ENVIRONMENT_LABELS: Record<FbrEnvironmentName, string> = {
  SANDBOX: "Sandbox (testing)",
  PRODUCTION: "Production (live)",
};

export const FBR_GATEWAY = "https://gw.fbr.gov.pk";

/** The sandbox token goes to the _sb URLs, the production token to the plain ones (guide §5.1). */
export const FBR_ENDPOINTS = {
  SANDBOX: {
    post: `${FBR_GATEWAY}/di_data/v1/di/postinvoicedata_sb`,
    validate: `${FBR_GATEWAY}/di_data/v1/di/validateinvoicedata_sb`,
  },
  PRODUCTION: {
    post: `${FBR_GATEWAY}/di_data/v1/di/postinvoicedata`,
    validate: `${FBR_GATEWAY}/di_data/v1/di/validateinvoicedata`,
  },
} as const satisfies Record<FbrEnvironmentName, { post: string; validate: string }>;

export const FBR_REFERENCE_ENDPOINTS = {
  PROVINCE: `${FBR_GATEWAY}/pdi/v1/provinces`,
  DOC_TYPE: `${FBR_GATEWAY}/pdi/v1/doctypecode`,
  HS_CODE: `${FBR_GATEWAY}/pdi/v1/itemdesccode`,
  UOM: `${FBR_GATEWAY}/pdi/v1/uom`,
  SALE_TYPE: `${FBR_GATEWAY}/pdi/v1/transtypecode`,
  SRO_ITEM: `${FBR_GATEWAY}/pdi/v1/sroitemcode`,
} as const;
export type FbrReferenceKindName = keyof typeof FBR_REFERENCE_ENDPOINTS;

export const FBR_STATL_URL = `${FBR_GATEWAY}/dist/v1/statl`;
export const FBR_REG_TYPE_URL = `${FBR_GATEWAY}/dist/v1/Get_Reg_Type`;

/**
 * Ledgerly document types that are reported to FBR, and the invoiceType FBR
 * knows them by. A credit note (refund invoice) carries the original FBR
 * invoice number in invoiceRefNo. Advance invoices are not a supply and carry
 * no tax, so they are not reported.
 */
export const FBR_INVOICE_TYPES = {
  INVOICE: "Sale Invoice",
  ARREARS_INVOICE: "Sale Invoice",
  REFUND_INVOICE: "Debit Note",
} as const;
export type FbrDocumentType = keyof typeof FBR_INVOICE_TYPES;

export function isFbrDocumentType(type: string): type is FbrDocumentType {
  return Object.prototype.hasOwnProperty.call(FBR_INVOICE_TYPES, type);
}

/** Province names as PRAL's /pdi/v1/provinces returns them. */
export const FBR_PROVINCES = [
  "Balochistan",
  "Azad Jammu and Kashmir",
  "Capital Territory",
  "Khyber Pakhtunkhwa",
  "Punjab",
  "Sindh",
  "Gilgit Baltistan",
] as const;

export const FBR_DEFAULT_SALE_TYPE = "Goods at standard rate (default)";

/** Sandbox scenarios are SN001 onward; vendors cover all 28 so any assignment is met (guide §7). */
export const FBR_SCENARIOS = Array.from({ length: 28 }, (_, i) => `SN${String(i + 1).padStart(3, "0")}`);

export const FBR_REGISTRATION_TYPES = ["REGISTERED", "UNREGISTERED"] as const;
export const FBR_REGISTRATION_LABELS: Record<(typeof FBR_REGISTRATION_TYPES)[number], string> = {
  REGISTERED: "Registered",
  UNREGISTERED: "Unregistered",
};

/** Back-off between retries of a timeout or 5xx (guide §6.2). After the last step it repeats. */
export const FBR_RETRY_DELAYS_MS = [1_000, 5_000, 30_000, 120_000, 600_000] as const;

/** Invoices FBR could not take must be uploaded within 24 hours (guide §6.2). */
export const FBR_OFFLINE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** FBR allows a bona fide cancel or edit within 72 hours of acceptance (Sales Tax General Order 01 of 2026). */
export const FBR_EDIT_WINDOW_MS = 72 * 60 * 60 * 1000;

/** Queued longer than this, the company admins are told (guide §6.2). */
export const FBR_STUCK_AFTER_MS = 60 * 60 * 1000;

/** How long one submission may hold its claim on the document. */
export const FBR_CLAIM_MS = 60_000;

/** Per-call timeout towards PRAL. */
export const FBR_TIMEOUT_MS = 20_000;

/** Common error codes from the PRAL spec, in words a user can act on (guide §5.4). */
export const FBR_ERROR_HINTS: Record<string, string> = {
  "0001": "The seller is not registered for sales tax with FBR. Check the NTN in Settings → Company profile.",
  "0002": "The buyer's NTN/CNIC or registration type is not valid. Check the customer's FBR details.",
  "0046": "A line has no tax rate. Give every line a sales tax rate.",
  "0052": "An item's HS code does not match its sale type. Check the item's FBR details.",
  "0401": "FBR did not accept the seller's token. Paste a fresh token in Settings → FBR Digital Invoicing.",
  "0402": "FBR did not accept the token for this buyer. Paste a fresh token in Settings → FBR Digital Invoicing.",
};
