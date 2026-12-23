import "server-only";

import type { DocumentStatus, Prisma } from "@/generated/prisma/client";
import { MIRROR, configFor, isMeasure } from "@/lib/documents/config";
import { D, type Decimal, toDbString } from "@/lib/money";
import type { TenantContext } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

/** Documents that count toward a source's counters. Drafts are proposals; voids never happened. */
export const LIVE: DocumentStatus[] = ["PENDING_APPROVAL", "APPROVED", "SENT", "PARTIAL", "COMPLETED", "PAID"];
const LIVE_SET = new Set<DocumentStatus>(LIVE);

/**
 * Rebuild a source document's per-line counters and status from its links
 * (PLAN.md §7: "from the links, never from a flag"). Safe to call any time.
 *
 * - Each link adds its quantity to the counter its conversion consumes.
 * - An invoice (bill) made straight from an order delivers (receives) what it
 *   moves itself (its line's qtyDelivered), so the order knows not to again.
 * - An invoice (bill) made from a delivery note (GRN) also counts as invoicing
 *   (billing) the order that delivery came from.
 */
export async function recomputeSource(tx: Tx, ctx: TenantContext, sourceId: string): Promise<void> {
  const source = await tx.document.findFirst({
    where: { id: sourceId, organizationId: ctx.organizationId },
    include: {
      lines: {
        include: {
          linksFrom: {
            include: {
              toDocument: { select: { type: true, status: true } },
              toLine: {
                select: {
                  qtyDelivered: true,
                  linksFrom: { include: { toDocument: { select: { type: true, status: true } } } },
                },
              },
            },
          },
        },
      },
      linksFrom: { where: { fromLineId: null }, include: { toDocument: { select: { status: true } } } },
    },
  });
  if (!source) return;
  const cfg = configFor(source.type);
  const tracked = new Set(Object.values(cfg.targets).filter(isMeasure));
  const m = MIRROR[cfg.direction];

  let anyConsumed = false;
  let allDone = source.lines.length > 0;
  for (const line of source.lines) {
    const c = { qtyInvoiced: D(0), qtyDelivered: D(0), qtyReturned: D(0) };
    for (const link of line.linksFrom) {
      if (!LIVE_SET.has(link.toDocument.status)) continue;
      const mode = cfg.targets[link.toDocument.type];
      if (isMeasure(mode)) c[mode] = c[mode].plus(D(link.quantity));
      // Stock the invoice itself shipped counts as delivered on the order.
      if (cfg.targets[m.receipt] && link.toDocument.type !== m.receipt && link.toLine) c.qtyDelivered = c.qtyDelivered.plus(D(link.toLine.qtyDelivered));
      // Order → delivery → invoice: the order is invoiced too.
      if (source.type === m.order && link.toDocument.type === m.receipt && link.toLine) {
        for (const onward of link.toLine.linksFrom) {
          if (LIVE_SET.has(onward.toDocument.status) && onward.toDocument.type === m.bill) c.qtyInvoiced = c.qtyInvoiced.plus(D(onward.quantity));
        }
      }
    }
    // Only the counters this type tracks: an invoice line's qtyDelivered is what
    // the invoice itself shipped, and must survive a refund being raised from it.
    const data: Record<string, string> = {};
    for (const m of tracked) data[m] = toDbString(c[m]);
    if (tracked.size > 0) await tx.documentLine.update({ where: { id: line.id }, data });
    if (cfg.completesOn) {
      const done = c[cfg.completesOn];
      if (done.greaterThan(0)) anyConsumed = true;
      if (done.lessThan(D(line.quantity))) allDone = false;
    }
  }
  if (source.linksFrom.some((l) => LIVE_SET.has(l.toDocument.status))) anyConsumed = true;

  if (cfg.completesOn && ["APPROVED", "SENT", "PARTIAL", "COMPLETED"].includes(source.status)) {
    const status: DocumentStatus = allDone ? "COMPLETED" : anyConsumed ? "PARTIAL" : source.sentAt ? "SENT" : "APPROVED";
    if (status !== source.status) await tx.document.update({ where: { id: source.id }, data: { status } });
  }
}

/** All documents a document was converted from, so they can be recomputed together. */
export async function sourcesOf(tx: Tx, ctx: TenantContext, documentId: string): Promise<string[]> {
  const links = await tx.documentLink.findMany({ where: { organizationId: ctx.organizationId, toDocumentId: documentId }, select: { fromDocumentId: true } });
  const direct = [...new Set(links.map((l) => l.fromDocumentId))];
  // A delivery note's own order also moves when the delivery is invoiced.
  const upstream = await tx.documentLink.findMany({ where: { organizationId: ctx.organizationId, toDocumentId: { in: direct } }, select: { fromDocumentId: true } });
  return [...new Set([...direct, ...upstream.map((u) => u.fromDocumentId)])];
}

/** Open amount on a receivable or a credit. */
export const openAmount = (d: { total: Decimal | Prisma.Decimal | string; amountPaid: Decimal | Prisma.Decimal | string; amountCredited: Decimal | Prisma.Decimal | string }) =>
  D(d.total).minus(D(d.amountPaid)).minus(D(d.amountCredited));

/** Paid/part-paid status of a receivable or credit, from what has been settled against it. */
export async function refreshSettlement(tx: Tx, documentId: string): Promise<void> {
  const d = await tx.document.findUnique({ where: { id: documentId }, select: { status: true, total: true, amountPaid: true, amountCredited: true } });
  if (!d || !["APPROVED", "SENT", "PARTIAL", "PAID"].includes(d.status)) return;
  const open = openAmount(d);
  const settled = D(d.amountPaid).plus(D(d.amountCredited));
  const status: DocumentStatus = open.lessThanOrEqualTo(0) && D(d.total).greaterThan(0) ? "PAID" : settled.greaterThan(0) ? "PARTIAL" : "APPROVED";
  if (status !== d.status) await tx.document.update({ where: { id: documentId }, data: { status } });
}
