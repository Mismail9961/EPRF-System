import "server-only";

import type { JournalSource, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { configFor, isMeasure } from "@/lib/documents/config";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { D, min, toDbString } from "@/lib/money";
import { recordAudit } from "@/server/audit";
import { type CostLine, type SalesPostingInput, buildSalesLines } from "@/server/posting/sales";
import { recordMovement, reverseMovements } from "@/server/services/inventory";
import { postJournal, reverseJournal, systemAccountIds } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

import { withinEditWindow } from "@/lib/fbr/rules";

import { LIVE, recomputeSource, refreshSettlement, sourcesOf } from "./links";
import { postPurchase } from "./post-purchase";
import { remaining } from "./lines";

type Tx = Prisma.TransactionClient;

const loadForPosting = (tx: Tx, ctx: TenantContext, id: string) =>
  tx.document.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      party: { select: { id: true, name: true } },
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          item: { select: { id: true, name: true, type: true, incomeAccountId: true, expenseAccountId: true, inventoryAccountId: true } },
          taxRate: { select: { id: true, outputAccountId: true, inputAccountId: true } },
          linksTo: { include: { fromLine: true, fromDocument: { select: { id: true, type: true, number: true } } } },
        },
      },
    },
  });

/** Refuse a conversion that takes more than the source still has open. */
async function assertQuantities(tx: Tx, ctx: TenantContext, doc: NonNullable<Awaited<ReturnType<typeof loadForPosting>>>) {
  const sources = new Set(doc.lines.flatMap((l) => l.linksTo.map((k) => k.fromDocumentId)));
  for (const s of sources) await recomputeSource(tx, ctx, s);
  for (const line of doc.lines) {
    for (const link of line.linksTo) {
      const mode = configFor(link.fromDocument.type).targets[doc.type];
      if (!isMeasure(mode) || !link.fromLineId) continue;
      const fresh = await tx.documentLine.findUnique({ where: { id: link.fromLineId } });
      if (!fresh) continue;
      const open = remaining(fresh, mode);
      if (D(link.quantity).greaterThan(open)) {
        throw new ConflictError(`Line ${line.lineNo}: only ${open.toString()} of ${line.description} is still open on ${link.fromDocument.number}.`);
      }
    }
  }
}

/**
 * Approve a draft: number stays, status becomes APPROVED, and for posting
 * types stock moves and the journal is written, all in the caller's transaction.
 */
export async function approveInTx(tx: Tx, ctx: TenantContext, id: string) {
  const doc = await loadForPosting(tx, ctx, id);
  if (!doc) throw new NotFoundError("Document");
  const cfg = configFor(doc.type);
  if (doc.status !== "DRAFT" && doc.status !== "PENDING_APPROVAL") throw new ConflictError(`${doc.number} is already ${doc.status.toLowerCase()}.`);
  await assertQuantities(tx, ctx, doc);

  let journalEntryId: string | null = null;
  if (cfg.posts && cfg.direction === "PURCHASE") {
    journalEntryId = await postPurchase(tx, ctx, doc, cfg);
  } else if (cfg.posts) {
    const acc = await systemAccountIds(tx, ctx.organizationId, [
      "ACCOUNTS_RECEIVABLE", "SALES", "SALES_RETURNS", "CUSTOMER_ADVANCES", "OUTPUT_TAX", "COST_OF_GOODS_SOLD", "INVENTORY",
    ]);
    const cost: CostLine[] = [];

    if (cfg.stock) {
      for (const line of doc.lines) {
        if (line.item?.type !== "INVENTORY") continue;
        // How much of this line moves stock now.
        let qty = D(line.quantity);
        let returnCost: string | undefined;
        if (doc.type === "INVOICE") {
          const src = line.linksTo[0];
          if (src?.fromDocument.type === "DELIVERY_NOTE") qty = D(0);
          else if (src?.fromDocument.type === "SALE_ORDER" && src.fromLineId) {
            // Only what the order has not already delivered (read fresh: counters were just rebuilt).
            const order = await tx.documentLine.findUnique({ where: { id: src.fromLineId } });
            if (order) qty = min(qty, D(order.quantity).minus(D(order.qtyDelivered))).clamp(0, qty);
          }
        }
        if (doc.type === "RETURN_DELIVERY_NOTE") {
          const src = line.linksTo[0]?.fromLine;
          if (src && !D(src.unitCost).isZero()) returnCost = src.unitCost.toString();
        }
        if (qty.isZero()) continue;
        const moved = await recordMovement(tx, ctx, {
          itemId: line.item.id,
          warehouseId: line.warehouseId ?? doc.warehouseId!,
          date: doc.date,
          type: cfg.stock === "out" ? "SALE" : "RETURN_IN",
          direction: cfg.stock,
          quantity: qty,
          unitCost: returnCost,
          sourceType: doc.type,
          sourceId: doc.id,
          sourceLineId: line.id,
          note: doc.number,
        });
        await tx.documentLine.update({ where: { id: line.id }, data: { unitCost: moved.unitCost.toFixed(6), ...(doc.type === "INVOICE" ? { qtyDelivered: toDbString(qty) } : {}) } });
        cost.push({ cogsAccountId: line.item.expenseAccountId ?? acc.COST_OF_GOODS_SOLD, inventoryAccountId: line.item.inventoryAccountId ?? acc.INVENTORY, value: moved.value });
      }
    }

    const input: SalesPostingInput = {
      type: doc.type as SalesPostingInput["type"],
      partyId: doc.partyId,
      number: doc.number,
      rate: doc.exchangeRate.toString(),
      revenue: cfg.priced ? doc.lines.map((l) => ({ accountId: l.ledgerAccountId ?? l.item?.incomeAccountId ?? acc.SALES, amount: D(l.lineTotal).minus(D(l.taxAmount)) })) : [],
      tax: cfg.tax ? doc.lines.filter((l) => l.taxRate && !D(l.taxAmount).isZero()).map((l) => ({ taxRateId: l.taxRate!.id, accountId: l.taxRate!.outputAccountId ?? acc.OUTPUT_TAX, amount: l.taxAmount })) : [],
      cost,
      accounts: { receivable: acc.ACCOUNTS_RECEIVABLE, salesReturns: acc.SALES_RETURNS, customerAdvances: acc.CUSTOMER_ADVANCES },
    };
    const lines = buildSalesLines(input);
    if (lines.length > 0) {
      const posted = await postJournal(tx, ctx, {
        date: doc.date,
        source: doc.type as JournalSource,
        sourceType: doc.type,
        sourceId: doc.id,
        memo: `${cfg.one} ${doc.number}: ${doc.party.name}`,
        lines: lines.map((l) => (l.partyId ? l : { ...l, partyId: doc.partyId })),
      });
      journalEntryId = posted.id;
    }
  }

  await tx.document.update({ where: { id: doc.id }, data: { status: "APPROVED", approvedById: ctx.userId, approvedAt: new Date(), journalEntryId } });
  for (const s of await sourcesOf(tx, ctx, doc.id)) await recomputeSource(tx, ctx, s);
  await recordAudit(ctx, { action: "APPROVE", entity: "Document", entityId: doc.id, summary: `Approved ${cfg.one.toLowerCase()} ${doc.number}${journalEntryId ? " and posted it" : ""}` }, tx);
  return { id: doc.id };
}

export const approveDocument = (ctx: TenantContext, id: string) => db.$transaction((tx) => approveInTx(tx, ctx, id));

/**
 * FBR's 72-hour rule (D43): an invoice FBR accepted can be cancelled only
 * through FBR, within 72 hours; after that a credit note corrects it. One
 * being sent right now cannot be voided until the answer is in.
 */
function fbrVoidCheck(doc: { number: string; fbrStatus: string | null; fbrInvoiceNumber: string | null; fbrSubmittedAt: Date | null; fbrLockedUntil: Date | null }, now: Date): string {
  if (doc.fbrLockedUntil && doc.fbrLockedUntil > now) throw new ConflictError(`${doc.number} is being sent to FBR right now. Try again in a minute.`);
  if (doc.fbrStatus !== "ACCEPTED" || !doc.fbrInvoiceNumber) return "";
  if (!withinEditWindow(doc.fbrSubmittedAt, now)) {
    throw new ConflictError(`FBR accepted ${doc.number} as ${doc.fbrInvoiceNumber} more than 72 hours ago, so it can no longer be cancelled. Issue a credit note against it instead, or file an amend/cancel request in IRIS for the Commissioner's approval.`);
  }
  return ` (FBR invoice ${doc.fbrInvoiceNumber}: cancel it in the FBR Digital Invoicing portal as well)`;
}

async function assertNothingOnward(tx: Tx, ctx: TenantContext, id: string, number: string) {
  const onward = await tx.documentLink.findMany({
    where: { organizationId: ctx.organizationId, fromDocumentId: id, toDocument: { status: { in: [...LIVE, "DRAFT"] } } },
    include: { toDocument: { select: { number: true } } },
    distinct: ["toDocumentId"],
  });
  if (onward.length > 0) throw new ConflictError(`${onward.map((o) => o.toDocument.number).join(", ")} ${onward.length === 1 ? "was" : "were"} made from ${number}. Void or delete ${onward.length === 1 ? "it" : "them"} first.`);
}

/** Void a posted document: mirror journal, stock put back, status VOID (D10). */
export async function voidDocument(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const doc = await tx.document.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { allocations: true, advancesGiven: true, advancesApplied: true } } } });
    if (!doc) throw new NotFoundError("Document");
    const cfg = configFor(doc.type);
    if (!cfg.posts) throw new ConflictError(`A ${cfg.one.toLowerCase()} is cancelled, not voided.`);
    if (doc.status === "DRAFT") throw new ConflictError("Drafts are deleted, not voided.");
    if (doc.status === "VOID") throw new ConflictError(`${doc.number} is already void.`);
    if (doc._count.allocations > 0) throw new ConflictError(`Payments are applied to ${doc.number}. Void those payments first.`);
    if (doc._count.advancesGiven + doc._count.advancesApplied > 0) throw new ConflictError(`Credits or advances are applied to ${doc.number}. Remove those applications first.`);
    await assertNothingOnward(tx, ctx, id, doc.number);
    const fbr = fbrVoidCheck(doc, new Date());

    if (doc.journalEntryId) await reverseJournal(tx, ctx, doc.journalEntryId, { memo: `Void ${doc.number}: ${reason}` });
    if (cfg.stock) await reverseMovements(tx, ctx, doc.type, doc.id, doc.date);
    await tx.document.update({ where: { id }, data: { status: "VOID", voidedAt: new Date(), voidReason: reason, fbrNextAttemptAt: null } });
    for (const s of await sourcesOf(tx, ctx, id)) await recomputeSource(tx, ctx, s);
    await recordAudit(ctx, { action: "VOID", entity: "Document", entityId: id, summary: `Voided ${cfg.one.toLowerCase()} ${doc.number}: ${reason}${fbr}` }, tx);
    return { id };
  });
}

/** Quotations and orders post nothing, so they are cancelled rather than voided. */
export async function cancelDocument(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const doc = await tx.document.findFirst({ where: { id, ...scope(ctx) } });
    if (!doc) throw new NotFoundError("Document");
    const cfg = configFor(doc.type);
    if (cfg.posts) throw new ConflictError(`A posted ${cfg.one.toLowerCase()} is voided, not cancelled.`);
    if (["CANCELLED", "COMPLETED"].includes(doc.status)) throw new ConflictError(`${doc.number} is already ${doc.status.toLowerCase()}.`);
    await assertNothingOnward(tx, ctx, id, doc.number);
    await tx.document.update({ where: { id }, data: { status: "CANCELLED", voidedAt: new Date(), voidReason: reason } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Document", entityId: id, summary: `Cancelled ${cfg.one.toLowerCase()} ${doc.number}: ${reason}` }, tx);
    return { id };
  });
}

export { refreshSettlement };
