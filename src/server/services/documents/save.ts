import "server-only";

import type { DocumentType, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { type DocTypeConfig, configFor } from "@/lib/documents/config";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { decimalString, nullable, parseDate, parseOptionalDate } from "@/lib/validations/common";
import type { DocumentInput } from "@/lib/validations/documents";
import { recordAudit } from "@/server/audit";
import { nextNumber } from "@/server/services/numbering";
import { rateFor } from "@/server/services/settings";
import { type TenantContext, scope } from "@/server/tenant";

import { priceLines } from "./lines";
import { approveInTx } from "./post";
import { resolveTypedCustomer } from "./typed-party";

type Tx = Prisma.TransactionClient;

const CONVERTIBLE = ["APPROVED", "SENT", "PARTIAL", "COMPLETED", "PAID"];

async function assertSource(tx: Tx, ctx: TenantContext, cfg: DocTypeConfig, input: DocumentInput) {
  if (!input.fromDocumentId) {
    if (input.lines.some((l) => l.fromLineId)) throw new ValidationError("These lines came from another document that is no longer attached.");
    return null;
  }
  const from = await tx.document.findFirst({
    where: { id: input.fromDocumentId, ...scope(ctx) },
    select: { id: true, type: true, number: true, partyId: true, status: true, lines: { select: { id: true } } },
  });
  if (!from) throw new NotFoundError("Source document");
  const fromCfg = configFor(from.type);
  if (!fromCfg.targets[cfg.type]) throw new ConflictError(`A ${fromCfg.one.toLowerCase()} cannot be converted into a ${cfg.one.toLowerCase()}.`);
  if (!CONVERTIBLE.includes(from.status)) throw new ConflictError(`${from.number} is ${from.status.toLowerCase()}; approve it before converting.`);
  if (from.partyId !== input.partyId) throw new ConflictError(`${from.number} belongs to a different customer.`);
  const ids = new Set(from.lines.map((l) => l.id));
  input.lines.forEach((l, i) => {
    if (l.fromLineId && !ids.has(l.fromLineId)) throw new ValidationError(`Line ${i + 1} is not from ${from.number}.`);
  });
  return from;
}

async function header(tx: Tx, ctx: TenantContext, cfg: DocTypeConfig, input: DocumentInput) {
  const party = await tx.party.findFirst({
    where: { id: input.partyId, ...scope(ctx), type: { in: cfg.direction === "SALES" ? ["CUSTOMER", "BOTH"] : ["SUPPLIER", "BOTH"] } },
    select: { id: true, isActive: true, name: true },
  });
  if (!party) throw new NotFoundError(cfg.direction === "SALES" ? "Customer" : "Supplier");
  let warehouseId: string | null = null;
  if (cfg.stock) {
    const wh = input.warehouseId
      ? await tx.warehouse.findFirst({ where: { id: input.warehouseId, ...scope(ctx), isActive: true }, select: { id: true } })
      : await tx.warehouse.findFirst({ where: { ...scope(ctx), isActive: true }, orderBy: { isDefault: "desc" }, select: { id: true } });
    if (!wh) throw new NotFoundError("Warehouse");
    warehouseId = wh.id;
  }
  const date = parseDate(input.date);
  const exchangeRate = input.currency === ctx.baseCurrency ? "1" : input.exchangeRate ? decimalString(input.exchangeRate) : await rateFor(ctx, input.currency, date);
  if (Number(exchangeRate) <= 0) throw new ValidationError("Enter the exchange rate for this currency.", { exchangeRate: ["Enter a rate above zero."] });
  if (cfg.period && (!input.periodFrom || !input.periodTo)) throw new ValidationError("Give the period this arrears charge covers.", { periodFrom: ["Required for an arrears invoice."] });
  return {
    party,
    data: {
      partyId: party.id,
      date,
      dueDate: cfg.dueDate ? parseOptionalDate(input.dueDate) : null,
      validUntil: cfg.validUntil ? parseOptionalDate(input.validUntil) : null,
      periodFrom: cfg.period ? parseOptionalDate(input.periodFrom) : null,
      periodTo: cfg.period ? parseOptionalDate(input.periodTo) : null,
      reference: nullable(input.reference),
      warehouseId,
      currency: input.currency,
      exchangeRate,
      notes: nullable(input.notes),
      internalNotes: nullable(input.internalNotes),
      terms: nullable(input.terms),
    },
  };
}

async function writeLines(tx: Tx, ctx: TenantContext, documentId: string, fromDocumentId: string | null, priced: Awaited<ReturnType<typeof priceLines>>["lines"]) {
  for (const l of priced) {
    const line = await tx.documentLine.create({
      data: {
        ...scope(ctx),
        documentId,
        lineNo: l.lineNo,
        itemId: l.itemId,
        ledgerAccountId: l.ledgerAccountId,
        description: l.description,
        quantity: l.quantity,
        unitId: l.unitId,
        rate: l.rate,
        discountType: l.discountType,
        discountValue: l.discountValue,
        discountAmount: l.discountAmount,
        taxRateId: l.taxRateId,
        taxAmount: l.taxAmount,
        lineTotal: l.lineTotal,
        hsCode: l.hsCode,
        fbrUom: l.fbrUom,
        fbrSaleType: l.fbrSaleType,
      },
    });
    if (fromDocumentId && l.fromLineId) {
      await tx.documentLink.create({ data: { ...scope(ctx), fromDocumentId, toDocumentId: documentId, fromLineId: l.fromLineId, toLineId: line.id, quantity: l.quantity } });
    }
  }
  if (fromDocumentId && !priced.some((l) => l.fromLineId)) {
    await tx.documentLink.create({ data: { ...scope(ctx), fromDocumentId, toDocumentId: documentId } });
  }
}

/** A customer typed on the form becomes (or is matched to) a customer record first. */
async function withParty(tx: Tx, ctx: TenantContext, cfg: DocTypeConfig, input: DocumentInput): Promise<DocumentInput> {
  if (input.partyMode !== "TYPED") return input;
  if (cfg.direction !== "SALES") throw new ValidationError("Choose the supplier from your list.", { partyId: ["Choose a supplier."] });
  if (input.fromDocumentId) throw new ValidationError("A converted document keeps the customer of the document it came from.");
  return { ...input, partyMode: "EXISTING", partyId: await resolveTypedCustomer(tx, ctx, input.typedParty) };
}

export async function saveDocument(ctx: TenantContext, typed: DocumentInput) {
  const cfg = configFor(typed.type);
  return db.$transaction(async (tx) => {
    const input = await withParty(tx, ctx, cfg, typed);
    const from = await assertSource(tx, ctx, cfg, input);
    const { party, data } = await header(tx, ctx, cfg, input);
    const { lines, totals } = await priceLines(tx, ctx, cfg, input.lines);

    let doc;
    if (input.id) {
      const before = await tx.document.findFirst({ where: { id: input.id, ...scope(ctx), type: cfg.type as DocumentType }, include: { lines: true } });
      if (!before) throw new NotFoundError(cfg.one);
      if (before.status !== "DRAFT") throw new ConflictError(`${before.number} has been approved, so it can no longer be edited. Void it and make a new one.`);
      await tx.documentLink.deleteMany({ where: { organizationId: ctx.organizationId, toDocumentId: before.id } });
      await tx.documentLine.deleteMany({ where: { documentId: before.id } });
      doc = await tx.document.update({ where: { id: before.id }, data: { ...data, ...totals } });
      await writeLines(tx, ctx, doc.id, from?.id ?? null, lines);
      await recordAudit(ctx, { action: "UPDATE", entity: "Document", entityId: doc.id, before, after: { ...doc, lines }, summary: `Updated ${cfg.one.toLowerCase()} ${doc.number} for ${party.name}` }, tx);
    } else {
      const number = await nextNumber(tx, ctx.organizationId, cfg.type, data.date);
      doc = await tx.document.create({ data: { ...scope(ctx), ...data, ...totals, direction: cfg.direction, type: cfg.type as DocumentType, number, status: "DRAFT", createdById: ctx.userId } });
      await writeLines(tx, ctx, doc.id, from?.id ?? null, lines);
      await recordAudit(ctx, { action: "CREATE", entity: "Document", entityId: doc.id, after: { ...doc, lines }, summary: `Created ${cfg.one.toLowerCase()} ${doc.number} for ${party.name}${from ? ` from ${from.number}` : ""}` }, tx);
    }

    if (input.approve) await approveInTx(tx, ctx, doc.id);
    return { id: doc.id, number: doc.number };
  });
}

/** Drafts were never posted, so they may be deleted outright. */
export async function deleteDraft(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const d = await tx.document.findFirst({ where: { id, ...scope(ctx) }, include: { lines: true } });
    if (!d) throw new NotFoundError("Document");
    if (d.status !== "DRAFT") throw new ConflictError(`${d.number} has been approved. Void or cancel it instead.`);
    const onward = await tx.documentLink.count({ where: { organizationId: ctx.organizationId, fromDocumentId: id } });
    if (onward > 0) throw new ConflictError(`Documents were made from ${d.number}. Delete those first.`);
    await tx.document.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: "Document", entityId: id, before: d, summary: `Deleted draft ${configFor(d.type).one.toLowerCase()} ${d.number}` }, tx);
    return { id, type: d.type };
  });
}
