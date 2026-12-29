import "server-only";

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { AGING_BUCKETS, ageItems } from "@/lib/aging";
import { db } from "@/lib/db";
import { configFor, statusLabel } from "@/lib/documents/config";
import { formatters } from "@/lib/format";
import { D, amountInWords, calculateDocumentTotals } from "@/lib/money";
import { DocumentPdf, type PdfCompany, type PdfDocumentModel, StatementPdf } from "@/lib/pdf/document-pdf";
import { isFbrDocumentType } from "@/lib/fbr/constants";
import { formatAddress, readAddress } from "@/lib/validations/parties";
import { fbrQrDataUrl } from "@/server/fbr/qr";
import { getDocument } from "@/server/services/documents/queries";
import { openAmount } from "@/server/services/documents/links";
import { partyStatement } from "@/server/services/party-activity";
import { type TenantContext, scope } from "@/server/tenant";

/** Logos are fetched once and inlined, so a slow image host cannot break a PDF. */
async function inlineImage(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "image/png";
    if (!/^image\/(png|jpe?g)/.test(type)) return null; // react-pdf draws PNG and JPEG only
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

export async function company(ctx: TenantContext): Promise<PdfCompany> {
  const o = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId } });
  const address = [o.addressLine1, o.addressLine2, [o.city, o.state, o.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return {
    name: o.legalName || o.name,
    lines: [address, [o.phone, o.email].filter(Boolean).join("  "), [o.ntn && `NTN ${o.ntn}`, o.strn && `STRN ${o.strn}`].filter(Boolean).join("  "), o.website ?? ""].filter(Boolean),
    logo: await inlineImage(o.logo),
    accent: /^#[0-9a-fA-F]{6}$/.test(o.pdfAccentColor) ? o.pdfAccentColor : "#0f766e",
    footer: o.pdfFooter,
  };
}

const partyBlock = (p: { name: string; phone: string | null; email: string | null; ntn: string | null; strn: string | null }, address: unknown) =>
  ({
    name: p.name,
    lines: [formatAddress(readAddress(address)), [p.phone, p.email].filter(Boolean).join("  "), [p.ntn && `NTN ${p.ntn}`, p.strn && `STRN ${p.strn}`].filter(Boolean).join("  ")].filter(Boolean),
  });

/** FBR's number, QR code and logo once accepted; otherwise, for an invoice that should be with FBR, why it is not (D43). */
async function fbrBlock(
  doc: { type: string; status: string; fbrStatus: string | null; fbrInvoiceNumber: string | null; fbrSubmittedAt: Date | null; fbrEnvironment: string | null },
  org: { fbrEnabled: boolean; fbrLogoUrl: string | null; fbrSoftwareRegNo: string | null },
  f: ReturnType<typeof formatters>,
): Promise<Pick<PdfDocumentModel, "fbr" | "fbrNotice">> {
  if (!isFbrDocumentType(doc.type)) return { fbr: null, fbrNotice: null };
  if (doc.fbrStatus === "ACCEPTED" && doc.fbrInvoiceNumber) {
    const [qr, logo] = await Promise.all([fbrQrDataUrl(doc.fbrInvoiceNumber), inlineImage(org.fbrLogoUrl)]);
    const lines = [
      doc.fbrSubmittedAt ? `Reported to FBR ${f.dateTime(doc.fbrSubmittedAt)}` : "",
      org.fbrSoftwareRegNo ? `Software registration ${org.fbrSoftwareRegNo}` : "",
      doc.fbrEnvironment === "SANDBOX" ? "SANDBOX TEST INVOICE: not reported to FBR for tax." : "",
    ].filter(Boolean);
    return { fbr: { invoiceNumber: doc.fbrInvoiceNumber, qr, logo, lines }, fbrNotice: null };
  }
  if (["DRAFT", "VOID", "CANCELLED"].includes(doc.status)) return { fbr: null, fbrNotice: null };
  if (doc.fbrStatus === "QUEUED" || doc.fbrStatus === "OFFLINE") return { fbr: null, fbrNotice: "Issued offline: this invoice has not reached FBR yet. FBR's invoice number and QR code will be on the copy printed after it is accepted." };
  if (doc.fbrStatus === "REJECTED") return { fbr: null, fbrNotice: "FBR has not accepted this invoice. It carries no FBR invoice number." };
  if (org.fbrEnabled) return { fbr: null, fbrNotice: "This invoice has not been reported to FBR." };
  return { fbr: null, fbrNotice: null };
}

export async function documentPdfModel(ctx: TenantContext, id: string): Promise<{ model: PdfDocumentModel; fileName: string }> {
  const [doc, co, fbrOrg] = await Promise.all([
    getDocument(ctx, id),
    company(ctx),
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { fbrEnabled: true, fbrLogoUrl: true, fbrSoftwareRegNo: true } }),
  ]);
  const cfg = configFor(doc.type);
  const f = formatters(ctx);
  const money = (v: { toString(): string }) => f.money(v, doc.currency);
  const breakdown = calculateDocumentTotals(
    doc.lines.map((l) => ({ quantity: l.quantity.toString(), rate: l.rate.toString(), discountType: l.discountType, discountValue: l.discountValue.toString(), taxPercent: l.taxRate ? l.taxRate.rate.toString() : 0, taxRateId: l.taxRateId, taxName: l.taxRate?.name })),
  ).taxBreakdown;

  const meta = [
    { label: "Date", value: f.date(doc.date) },
    ...(doc.dueDate ? [{ label: "Due", value: f.date(doc.dueDate) }] : []),
    ...(doc.validUntil ? [{ label: "Valid until", value: f.date(doc.validUntil) }] : []),
    ...(doc.periodFrom && doc.periodTo ? [{ label: "Period", value: `${f.date(doc.periodFrom)} to ${f.date(doc.periodTo)}` }] : []),
    ...(doc.reference ? [{ label: "Reference", value: doc.reference }] : []),
    ...doc.linksTo.map((l) => ({ label: configFor(l.fromDocument.type).one, value: l.fromDocument.number })),
    ...(doc.currency !== ctx.baseCurrency ? [{ label: "Currency", value: doc.currency }] : []),
  ];
  const hasDiscount = doc.lines.some((l) => !D(l.discountAmount).isZero());
  const hasTax = cfg.tax && doc.lines.some((l) => !D(l.taxAmount).isZero());
  const totals = cfg.priced
    ? [
        { label: "Subtotal", value: money(doc.subtotal) },
        ...(D(doc.discountTotal).isZero() ? [] : [{ label: "Discount", value: `-${money(doc.discountTotal)}` }]),
        ...breakdown.map((t) => ({ label: t.name, value: money(t.amount) })),
        { label: "Total", value: money(doc.total), strong: true },
        ...(cfg.receivable && !D(doc.amountPaid).plus(D(doc.amountCredited)).isZero()
          ? [{ label: "Paid and credited", value: `-${money(D(doc.amountPaid).plus(D(doc.amountCredited)))}` }, { label: "Balance due", value: money(doc.open), strong: true }]
          : []),
      ]
    : [];
  const shipping = readAddress(doc.party.shippingAddress);
  const model: PdfDocumentModel = {
    company: co,
    title: cfg.type === "REFUND_INVOICE" ? "Credit note" : cfg.type === "INVOICE" ? "Tax invoice" : cfg.one,
    number: doc.number,
    meta,
    partyLabel: cfg.direction === "SALES" ? "Bill to" : "Supplier",
    party: partyBlock(doc.party, doc.party.billingAddress),
    shipTo: cfg.stock === "out" && formatAddress(shipping) && formatAddress(shipping) !== formatAddress(readAddress(doc.party.billingAddress)) ? { name: doc.party.name, lines: [formatAddress(shipping)] } : null,
    priced: cfg.priced,
    columns: { discount: hasDiscount, tax: hasTax },
    lines: doc.lines.map((l) => ({
      no: String(l.lineNo),
      description: l.description,
      detail: l.item?.sku ?? null,
      quantity: `${f.qty(l.quantity)}${l.unit ? ` ${l.unit.symbol}` : ""}`,
      rate: f.amount(l.rate),
      discount: D(l.discountAmount).isZero() ? "" : l.discountType === "PERCENT" ? `${D(l.discountValue).toString()}%` : f.amount(l.discountAmount),
      tax: l.taxRate ? `${D(l.taxRate.rate).toString()}%` : "",
      amount: f.amount(D(l.lineTotal).minus(D(l.taxAmount))),
    })),
    totals,
    amountInWords: cfg.priced ? amountInWords(doc.total.toString(), doc.currency) : null,
    notes: doc.notes,
    terms: doc.terms,
    status: ["DRAFT", "VOID", "CANCELLED", "PAID"].includes(doc.status) ? statusLabel(cfg, doc.status).toUpperCase() : null,
    ...(await fbrBlock(doc, fbrOrg, f)),
  };
  return { model, fileName: `${doc.number}.pdf` };
}

export async function renderDocumentPdf(ctx: TenantContext, id: string) {
  const { model, fileName } = await documentPdfModel(ctx, id);
  const buffer = await renderToBuffer(createElement(DocumentPdf, { m: model }) as Parameters<typeof renderToBuffer>[0]);
  return { buffer, fileName };
}

export async function renderStatementPdf(ctx: TenantContext, partyId: string, range: { from: Date; to: Date }) {
  const party = await db.party.findFirstOrThrow({ where: { id: partyId, ...scope(ctx) } });
  const kind = party.type === "SUPPLIER" ? "SUPPLIER" : "CUSTOMER";
  const [st, co, open] = await Promise.all([
    partyStatement(ctx, kind, partyId, range),
    company(ctx),
    db.document.findMany({
      where: { ...scope(ctx), partyId, type: { in: kind === "CUSTOMER" ? ["INVOICE", "ADVANCE_INVOICE", "ARREARS_INVOICE"] : ["BILL", "ADVANCE_BILL", "ARREARS_BILL"] }, status: { in: ["APPROVED", "SENT", "PARTIAL"] }, date: { lte: range.to } },
      select: { dueDate: true, total: true, amountPaid: true, amountCredited: true },
    }),
  ]);
  const f = formatters(ctx);
  const aging = ageItems(open.map((d) => ({ dueDate: d.dueDate, open: openAmount(d) })), range.to);
  const model = {
    company: co,
    party: partyBlock(party, party.billingAddress),
    period: `${f.date(range.from)} to ${f.date(range.to)}`,
    currency: ctx.baseCurrency,
    summary: [
      { label: "Opening balance", value: f.signed(st.opening) },
      { label: kind === "CUSTOMER" ? "Invoiced" : "Billed", value: f.amount(st.charges) },
      { label: kind === "CUSTOMER" ? "Received and credited" : "Paid and credited", value: f.amount(st.settlements) },
      { label: "Balance due", value: f.signed(st.closing) },
    ],
    rows: [
      { date: f.date(range.from), reference: "", description: "Opening balance", debit: "", credit: "", balance: f.signed(st.opening) },
      ...st.rows.map((r) => ({
        date: f.date(r.date),
        reference: r.reference,
        description: r.description,
        debit: r.increase.isZero() ? "" : f.amount(r.increase),
        credit: r.decrease.isZero() ? "" : f.amount(r.decrease),
        balance: f.signed(r.running),
      })),
    ],
    aging: AGING_BUCKETS.map((b) => ({ label: b, value: f.amount(aging[b]) })),
  };
  const buffer = await renderToBuffer(createElement(StatementPdf, { m: model }) as Parameters<typeof renderToBuffer>[0]);
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(range.to);
  return { buffer, fileName: `Statement ${party.code} ${stamp}.pdf` };
}
