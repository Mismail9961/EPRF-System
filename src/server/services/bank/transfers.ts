import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, toDbString } from "@/lib/money";
import type { ChequeStatusInput, TransferInput } from "@/lib/validations/bank";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { buildTransferLines } from "@/server/posting/bank";
import { postJournal, reverseJournal } from "@/server/services/ledger";
import { nextNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

import { voidPaymentInTx } from "./payments";

// ---------------------------------------------------------------------------
// Transfers
// ---------------------------------------------------------------------------

export const TRANSFER_SORTS = ["date", "number", "amount"] as const;

export function transferWhere(ctx: TenantContext, p: ListParams): Prisma.TransferWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.status === "void" ? { voidedAt: { not: null } } : p.status === "posted" ? { voidedAt: null } : {}),
    ...(range ? { date: range } : {}),
    ...(p.extra.account ? { OR: [{ fromBankAccountId: p.extra.account }, { toBankAccountId: p.extra.account }] } : {}),
    ...(p.q ? { AND: [{ OR: [{ number: { contains: p.q, mode: "insensitive" } }, { reference: { contains: p.q, mode: "insensitive" } }, { note: { contains: p.q, mode: "insensitive" } }] }] } : {}),
  };
}

export async function listTransfers(ctx: TenantContext, p: ListParams<(typeof TRANSFER_SORTS)[number]>) {
  const where = transferWhere(ctx, p);
  const orderBy: Prisma.TransferOrderByWithRelationInput[] = p.sort === "number" ? [{ number: p.dir }] : p.sort === "amount" ? [{ amount: p.dir }] : [{ date: p.dir }, { createdAt: p.dir }];
  const [rows, total] = await Promise.all([
    db.transfer.findMany({ where, orderBy, ...paginate(p), include: { fromBankAccount: { select: { name: true } }, toBankAccount: { select: { name: true } } } }),
    db.transfer.count({ where }),
  ]);
  return { rows, total };
}

/** Expense accounts for bank charges, with Bank Charges (6510) first when it exists. */
export async function feeAccountOptions(ctx: TenantContext) {
  const rows = await db.ledgerAccount.findMany({ where: { ...scope(ctx), isActive: true, type: "EXPENSE" }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
  const options = rows.map((r) => ({ value: r.id, label: `${r.code} ${r.name}` }));
  const charges = rows.find((r) => r.code === "6510");
  return { options, defaultId: charges?.id ?? "" };
}

export async function createTransfer(ctx: TenantContext, input: TransferInput) {
  return db.$transaction(async (tx) => {
    const [from, to] = await Promise.all([
      tx.bankAccount.findFirst({ where: { id: input.fromBankAccountId, ...scope(ctx) } }),
      tx.bankAccount.findFirst({ where: { id: input.toBankAccountId, ...scope(ctx) } }),
    ]);
    if (!from || !from.isActive) throw new ValidationError("Choose an active account to move money from.", { fromBankAccountId: ["Choose an active account."] });
    if (!to || !to.isActive) throw new ValidationError("Choose an active account to move money to.", { toBankAccountId: ["Choose an active account."] });
    if (from.currency !== ctx.baseCurrency || to.currency !== ctx.baseCurrency) {
      throw new ValidationError(`Transfers move ${ctx.baseCurrency} between ${ctx.baseCurrency} accounts. Record a currency exchange as a journal at the bank's rate.`);
    }
    const date = parseDate(input.date);
    const amount = D(decimalString(input.amount));
    const fee = D(decimalString(input.fee));
    const feeAccountId = fee.isZero() ? null : nullable(input.feeAccountId);
    if (feeAccountId) {
      const ok = await tx.ledgerAccount.findFirst({ where: { id: feeAccountId, ...scope(ctx), type: "EXPENSE", isActive: true }, select: { id: true } });
      if (!ok) throw new ValidationError("Choose an active expense account for bank charges.", { feeAccountId: ["Choose an expense account."] });
    }
    const number = await nextNumber(tx, ctx.organizationId, "TRANSFER", date);
    const transfer = await tx.transfer.create({
      data: { ...scope(ctx), number, date, fromBankAccountId: from.id, toBankAccountId: to.id, amount: toDbString(amount), fee: toDbString(fee), reference: nullable(input.reference), note: nullable(input.note) },
    });
    const posted = await postJournal(tx, ctx, {
      date,
      source: "BANK_TRANSFER",
      sourceType: "Transfer",
      sourceId: transfer.id,
      memo: `Transfer ${number}: ${from.name} to ${to.name}`,
      lines: buildTransferLines({ number, fromLedgerAccountId: from.ledgerAccountId, toLedgerAccountId: to.ledgerAccountId, amount, fee, feeAccountId }),
    });
    await tx.transfer.update({ where: { id: transfer.id }, data: { journalEntryId: posted.id } });
    await recordAudit(ctx, { action: "POST", entity: "Transfer", entityId: transfer.id, after: { number, amount: amount.toString(), fee: fee.toString() }, summary: `Transferred ${amount.toFixed(2)} from ${from.name} to ${to.name} (${number})` }, tx);
    return { id: transfer.id, number };
  });
}

export async function voidTransfer(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const t = await tx.transfer.findFirst({ where: { id, ...scope(ctx) } });
    if (!t) throw new NotFoundError("Transfer");
    if (t.voidedAt) throw new ConflictError(`${t.number} is already void.`);
    if (t.journalEntryId) await reverseJournal(tx, ctx, t.journalEntryId, { memo: `Void ${t.number}: ${reason}` });
    await tx.transfer.update({ where: { id }, data: { voidedAt: new Date() } });
    await recordAudit(ctx, { action: "VOID", entity: "Transfer", entityId: id, summary: `Voided transfer ${t.number}: ${reason}` }, tx);
    return { id };
  });
}

// ---------------------------------------------------------------------------
// Cheque register
// ---------------------------------------------------------------------------

export const CHEQUE_SORTS = ["dueDate", "issueDate", "amount"] as const;

export function chequeWhere(ctx: TenantContext, p: ListParams): Prisma.ChequeWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.extra.direction === "ISSUED" || p.extra.direction === "RECEIVED" ? { direction: p.extra.direction } : {}),
    ...(["PENDING", "DEPOSITED", "CLEARED", "BOUNCED", "CANCELLED"].includes(p.status) ? { status: p.status as "PENDING" } : {}),
    ...(range ? { dueDate: range } : {}),
    ...(p.party ? { partyId: p.party } : {}),
    ...(p.q ? { OR: [{ chequeNumber: { contains: p.q, mode: "insensitive" } }, { party: { name: { contains: p.q, mode: "insensitive" } } }] } : {}),
  };
}

export async function listCheques(ctx: TenantContext, p: ListParams<(typeof CHEQUE_SORTS)[number]>) {
  const where = chequeWhere(ctx, p);
  const [rows, total, pending] = await Promise.all([
    db.cheque.findMany({
      where,
      orderBy: [{ [p.sort]: p.dir }, { createdAt: "desc" }],
      ...paginate(p),
      include: { party: { select: { id: true, name: true } }, bankAccount: { select: { name: true } }, payment: { select: { id: true, number: true, direction: true, status: true } } },
    }),
    db.cheque.count({ where }),
    db.cheque.groupBy({ by: ["direction"], where: { ...scope(ctx), status: { in: ["PENDING", "DEPOSITED"] } }, _sum: { amount: true }, _count: { _all: true } }),
  ]);
  return { rows, total, pending: Object.fromEntries(pending.map((g) => [g.direction, { count: g._count._all, amount: D(g._sum.amount ?? 0) }])) as Record<"ISSUED" | "RECEIVED", { count: number; amount: ReturnType<typeof D> } | undefined> };
}

const NEXT: Record<string, string[]> = {
  PENDING: ["DEPOSITED", "CLEARED", "BOUNCED", "CANCELLED"],
  DEPOSITED: ["CLEARED", "BOUNCED"],
  CLEARED: [],
  BOUNCED: [],
  CANCELLED: [],
};

/**
 * Move a cheque along: deposited, cleared, bounced or cancelled. A bounced or
 * cancelled cheque never paid anything, so its payment is voided — the
 * reversal reopens the invoices or bills it settled.
 */
export async function updateChequeStatus(ctx: TenantContext, input: ChequeStatusInput) {
  return db.$transaction(async (tx) => {
    const cheque = await tx.cheque.findFirst({ where: { id: input.id, ...scope(ctx) }, include: { payment: { select: { id: true, status: true } } } });
    if (!cheque) throw new NotFoundError("Cheque");
    if (!NEXT[cheque.status]?.includes(input.status)) throw new ConflictError(`A ${cheque.status.toLowerCase()} cheque cannot be marked ${input.status.toLowerCase()}.`);
    const date = parseDate(input.date);
    if ((input.status === "BOUNCED" || input.status === "CANCELLED") && cheque.payment?.status === "POSTED") {
      await voidPaymentInTx(tx, ctx, cheque.payment.id, `Cheque ${cheque.chequeNumber} ${input.status === "BOUNCED" ? "bounced" : "cancelled"}${input.reason ? `: ${input.reason}` : ""}`);
    }
    await tx.cheque.update({ where: { id: cheque.id }, data: { status: input.status, ...(input.status === "CLEARED" ? { clearedDate: date } : {}), ...(input.reason ? { note: input.reason } : {}) } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Cheque", entityId: cheque.id, before: { status: cheque.status }, after: { status: input.status }, summary: `Cheque ${cheque.chequeNumber} marked ${input.status.toLowerCase()}` }, tx);
    return { id: cheque.id };
  });
}

export async function getTransfer(ctx: TenantContext, id: string) {
  const t = await db.transfer.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      fromBankAccount: { select: { id: true, name: true } },
      toBankAccount: { select: { id: true, name: true } },
      journalEntry: { select: { id: true, entryNo: true, reversedBy: { select: { id: true, entryNo: true } } } },
    },
  });
  if (!t) throw new NotFoundError("Transfer");
  return t;
}
