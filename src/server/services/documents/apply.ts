import "server-only";

import { db } from "@/lib/db";
import { configFor } from "@/lib/documents/config";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { D, toDbString } from "@/lib/money";
import { decimalString, parseDate } from "@/lib/validations/common";
import type { ApplyCreditInput } from "@/lib/validations/documents";
import { recordAudit } from "@/server/audit";
import { buildAdvanceApplicationLines } from "@/server/posting/sales";
import { postJournal, reverseJournal, systemAccountIds } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

import { openAmount, refreshSettlement } from "./links";

const OPEN = ["APPROVED", "SENT", "PARTIAL"] as const;
const RECEIVABLE = ["INVOICE", "ARREARS_INVOICE"] as const;

/** What a credit note or advance still has to give. */
export async function creditAvailable(ctx: TenantContext, sourceId: string) {
  const src = await db.document.findFirst({ where: { id: sourceId, ...scope(ctx) }, include: { advancesGiven: { select: { amount: true } } } });
  if (!src) throw new NotFoundError("Document");
  const applied = src.advancesGiven.reduce((a, x) => a.plus(D(x.amount)), D(0));
  return { src, applied, available: D(src.total).minus(applied).minus(src.type === "REFUND_INVOICE" ? D(src.amountPaid) : D(0)) };
}

/** Open invoices of the same customer and currency a credit could go against. */
export async function applicableInvoices(ctx: TenantContext, sourceId: string) {
  const { src } = await creditAvailable(ctx, sourceId);
  const rows = await db.document.findMany({
    where: { ...scope(ctx), partyId: src.partyId, currency: src.currency, type: { in: [...RECEIVABLE] }, status: { in: [...OPEN] } },
    orderBy: [{ dueDate: "asc" }, { date: "asc" }],
    select: { id: true, number: true, date: true, dueDate: true, total: true, amountPaid: true, amountCredited: true },
  });
  return rows.map((r) => ({ ...r, open: openAmount(r) })).filter((r) => r.open.greaterThan(0));
}

/**
 * Apply a refund invoice (credit note) or an advance invoice to invoices.
 * A credit note only matches open items: both sides are already in AR, so no
 * journal is needed. An advance moves money out of Customer Advances (D6).
 */
export async function applyCredit(ctx: TenantContext, input: ApplyCreditInput) {
  return db.$transaction(async (tx) => {
    const src = await tx.document.findFirst({ where: { id: input.sourceId, ...scope(ctx) }, include: { advancesGiven: { select: { amount: true } } } });
    if (!src) throw new NotFoundError("Document");
    if (src.type !== "REFUND_INVOICE" && src.type !== "ADVANCE_INVOICE") throw new ConflictError("Only refund invoices and advance invoices can be applied.");
    if (!["APPROVED", "SENT", "PARTIAL", "PAID"].includes(src.status)) throw new ConflictError(`${src.number} must be approved first.`);
    const applied = src.advancesGiven.reduce((a, x) => a.plus(D(x.amount)), D(0));
    const available = D(src.total).minus(applied).minus(src.type === "REFUND_INVOICE" ? D(src.amountPaid) : D(0));

    const wanted = input.allocations.filter((a) => /[1-9]/.test(a.amount)).map((a) => ({ documentId: a.documentId, amount: D(decimalString(a.amount)) }));
    const total = wanted.reduce((a, w) => a.plus(w.amount), D(0));
    if (total.greaterThan(available)) throw new ValidationError(`Only ${available.toFixed(2)} is left on ${src.number}.`);

    const acc = src.type === "ADVANCE_INVOICE" ? await systemAccountIds(tx, ctx.organizationId, ["CUSTOMER_ADVANCES", "ACCOUNTS_RECEIVABLE"]) : null;
    const date = parseDate(input.date);
    const numbers: string[] = [];
    for (const w of wanted) {
      const inv = await tx.document.findFirst({ where: { id: w.documentId, ...scope(ctx), partyId: src.partyId, type: { in: [...RECEIVABLE] }, status: { in: [...OPEN] } } });
      if (!inv) throw new NotFoundError("Invoice");
      if (inv.currency !== src.currency) throw new ConflictError(`${inv.number} is in ${inv.currency}; ${src.number} is in ${src.currency}.`);
      const open = openAmount(inv);
      if (w.amount.greaterThan(open)) throw new ValidationError(`${inv.number} has only ${open.toFixed(2)} open.`);
      const existing = await tx.advanceAdjustment.findUnique({ where: { advanceDocumentId_appliedToDocumentId: { advanceDocumentId: src.id, appliedToDocumentId: inv.id } } });
      if (existing) throw new ConflictError(`${src.number} is already applied to ${inv.number}. Remove that application to change it.`);

      let journalEntryId: string | null = null;
      if (acc) {
        const posted = await postJournal(tx, ctx, {
          date,
          source: "ADVANCE_INVOICE",
          sourceType: "ADVANCE_INVOICE",
          sourceId: src.id,
          memo: `Advance ${src.number} applied to ${inv.number}`,
          lines: buildAdvanceApplicationLines({ amount: w.amount, rate: src.exchangeRate.toString(), partyId: src.partyId, customerAdvances: acc.CUSTOMER_ADVANCES, receivable: acc.ACCOUNTS_RECEIVABLE, memo: `${src.number} to ${inv.number}` }),
        });
        journalEntryId = posted.id;
      }
      await tx.advanceAdjustment.create({ data: { ...scope(ctx), advanceDocumentId: src.id, appliedToDocumentId: inv.id, amount: toDbString(w.amount), journalEntryId } });
      await tx.document.update({ where: { id: inv.id }, data: { amountCredited: toDbString(D(inv.amountCredited).plus(w.amount)) } });
      await refreshSettlement(tx, inv.id);
      numbers.push(inv.number);
    }
    // A credit note that has been used up is settled too.
    if (src.type === "REFUND_INVOICE") {
      await tx.document.update({ where: { id: src.id }, data: { amountCredited: toDbString(applied.plus(total)) } });
      await refreshSettlement(tx, src.id);
    }
    await recordAudit(ctx, { action: "UPDATE", entity: "Document", entityId: src.id, after: { allocations: wanted.map((w) => ({ ...w, amount: w.amount.toString() })) }, summary: `Applied ${total.toFixed(2)} of ${src.number} to ${numbers.join(", ")}` }, tx);
    return { id: src.id };
  });
}

/** Undo one application: journal reversed (advances), amounts restored. */
export async function removeApplication(ctx: TenantContext, applicationId: string) {
  return db.$transaction(async (tx) => {
    const app = await tx.advanceAdjustment.findFirst({
      where: { id: applicationId, ...scope(ctx) },
      include: { advanceDocument: true, appliedToDocument: true },
    });
    if (!app) throw new NotFoundError("Application");
    if (app.journalEntryId) await reverseJournal(tx, ctx, app.journalEntryId, { memo: `Removed ${app.advanceDocument.number} from ${app.appliedToDocument.number}` });
    await tx.advanceAdjustment.delete({ where: { id: app.id } });
    const inv = app.appliedToDocument;
    await tx.document.update({ where: { id: inv.id }, data: { amountCredited: toDbString(D(inv.amountCredited).minus(D(app.amount))) } });
    await refreshSettlement(tx, inv.id);
    if (app.advanceDocument.type === "REFUND_INVOICE") {
      await tx.document.update({ where: { id: app.advanceDocument.id }, data: { amountCredited: toDbString(D(app.advanceDocument.amountCredited).minus(D(app.amount))) } });
      await refreshSettlement(tx, app.advanceDocument.id);
    }
    await recordAudit(ctx, { action: "UPDATE", entity: "Document", entityId: app.advanceDocumentId, summary: `Removed ${configFor(app.advanceDocument.type).one.toLowerCase()} ${app.advanceDocument.number} from ${inv.number}` }, tx);
    return { id: app.advanceDocumentId };
  });
}
