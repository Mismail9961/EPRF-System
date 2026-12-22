import "server-only";

import type { DocumentStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { D, type Decimal, sum } from "@/lib/money";
import type { PartyKind } from "@/lib/validations/parties";
import { typesFor } from "@/server/services/parties";
import { type TenantContext, scope } from "@/server/tenant";

const OPEN_STATUSES: DocumentStatus[] = ["APPROVED", "SENT", "PARTIAL"];
const RECEIVABLE_TYPES = { CUSTOMER: ["INVOICE", "ADVANCE_INVOICE", "ARREARS_INVOICE"], SUPPLIER: ["BILL", "ADVANCE_BILL", "ARREARS_BILL"] } as const;

async function controlAccount(ctx: TenantContext, kind: PartyKind) {
  const key = kind === "CUSTOMER" ? "ACCOUNTS_RECEIVABLE" : "ACCOUNTS_PAYABLE";
  const a = await db.ledgerAccount.findFirst({ where: { ...scope(ctx), systemKey: key }, select: { id: true } });
  if (!a) throw new NotFoundError(`System account ${key}`);
  return a.id;
}

/**
 * Statement of account from the ledger: every AR (customer) or AP (supplier)
 * line for the party, with the balance brought forward and a running balance.
 */
export async function partyStatement(ctx: TenantContext, kind: PartyKind, partyId: string, range: { from: Date; to: Date }) {
  const accountId = await controlAccount(ctx, kind);
  const sign = (dr: Decimal, cr: Decimal) => (kind === "CUSTOMER" ? dr.minus(cr) : cr.minus(dr));
  const base = { ...scope(ctx), ledgerAccountId: accountId, partyId };

  const [before, lines] = await Promise.all([
    db.journalLine.aggregate({ where: { ...base, date: { lt: range.from } }, _sum: { debit: true, credit: true } }),
    db.journalLine.findMany({
      where: { ...base, date: { gte: range.from, lte: range.to } },
      orderBy: [{ date: "asc" }, { journalEntry: { createdAt: "asc" } }, { lineNo: "asc" }],
      take: 5000,
      include: { journalEntry: { select: { id: true, entryNo: true, source: true, sourceType: true, sourceId: true, memo: true } } },
    }),
  ]);

  // Show document numbers rather than journal numbers where there is one.
  const docIds = lines.map((l) => l.journalEntry.sourceId).filter((v): v is string => !!v);
  const [docs, payments] = await Promise.all([
    db.document.findMany({ where: { ...scope(ctx), id: { in: docIds } }, select: { id: true, number: true, type: true, dueDate: true } }),
    db.payment.findMany({ where: { ...scope(ctx), id: { in: docIds } }, select: { id: true, number: true, reference: true } }),
  ]);
  const docMap = new Map(docs.map((d) => [d.id, d]));
  const payMap = new Map(payments.map((p) => [p.id, p]));

  const opening = sign(D(before._sum.debit ?? 0), D(before._sum.credit ?? 0));
  let running = opening;
  let charges = D(0);
  let settlements = D(0);
  const rows = lines.map((l) => {
    const dr = D(l.debit);
    const cr = D(l.credit);
    const increase = kind === "CUSTOMER" ? dr : cr;
    const decrease = kind === "CUSTOMER" ? cr : dr;
    charges = charges.plus(increase);
    settlements = settlements.plus(decrease);
    running = running.plus(sign(dr, cr));
    const sid = l.journalEntry.sourceId ?? "";
    const doc = docMap.get(sid);
    const pay = payMap.get(sid);
    return {
      id: l.id,
      date: l.date,
      entry: l.journalEntry,
      reference: doc?.number ?? pay?.number ?? l.journalEntry.entryNo,
      description: l.description ?? l.journalEntry.memo ?? "",
      dueDate: doc?.dueDate ?? null,
      increase,
      decrease,
      running,
    };
  });

  return { opening, rows, closing: running, charges, settlements };
}

/** Documents for the party (newest first), for the Transactions tab. */
export async function partyDocuments(ctx: TenantContext, kind: PartyKind, partyId: string, take = 100) {
  return db.document.findMany({
    where: { ...scope(ctx), partyId, direction: kind === "CUSTOMER" ? "SALES" : "PURCHASE" },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take,
    select: { id: true, type: true, number: true, date: true, dueDate: true, status: true, total: true, amountPaid: true, amountCredited: true, reference: true },
  });
}

export async function partyPayments(ctx: TenantContext, kind: PartyKind, partyId: string, take = 100) {
  return db.payment.findMany({
    where: { ...scope(ctx), partyId, direction: kind === "CUSTOMER" ? "RECEIVE" : "PAY" },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take,
    select: { id: true, number: true, date: true, amount: true, unapplied: true, method: true, status: true, reference: true },
  });
}

/** Open amount on a document: what is still owed against it. */
export const documentDue = (d: { total: Decimal | string; amountPaid: Decimal | string; amountCredited: Decimal | string }) =>
  D(d.total).minus(D(d.amountPaid)).minus(D(d.amountCredited));

/** Overview figures: overdue, and open invoices/bills by status. */
export async function partySummary(ctx: TenantContext, kind: PartyKind, partyId: string) {
  const party = await db.party.findFirst({ where: { id: partyId, ...scope(ctx), type: { in: typesFor(kind) } }, select: { id: true } });
  if (!party) throw new NotFoundError(kind === "CUSTOMER" ? "Customer" : "Supplier");
  const today = new Date(new Date().toISOString().slice(0, 10));
  const open = await db.document.findMany({
    where: { ...scope(ctx), partyId, type: { in: [...RECEIVABLE_TYPES[kind]] }, status: { in: OPEN_STATUSES } },
    select: { total: true, amountPaid: true, amountCredited: true, dueDate: true },
  });
  const overdue = sum(open.filter((d) => d.dueDate && d.dueDate < today).map(documentDue));
  const outstanding = sum(open.map(documentDue));
  return { openCount: open.length, outstanding, overdue };
}
