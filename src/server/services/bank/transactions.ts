import "server-only";

import type { BankTransactionType, JournalSource, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { D } from "@/lib/money";
import { type TenantContext, scope } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

function typeFor(source: JournalSource, amount: Prisma.Decimal | ReturnType<typeof D>): BankTransactionType {
  const inbound = D(amount.toString()).greaterThan(0);
  if (source === "BANK_TRANSFER") return inbound ? "TRANSFER_IN" : "TRANSFER_OUT";
  if (source === "PAYMENT" || source === "PAYROLL_PAYMENT") return inbound ? "PAYMENT_IN" : "PAYMENT_OUT";
  return inbound ? "DEPOSIT" : "WITHDRAWAL";
}

/**
 * Bank transactions are derived from the ledger (invariant 4): one row per
 * journal entry that moved the account, net of that entry's lines. This brings
 * the derived rows up to date — including entries posted before the account
 * was reconciled for the first time, manual journals and reversals. Serialised
 * per account with an advisory lock so two requests cannot insert twice.
 */
export async function syncBankTransactions(tx: Tx, ctx: TenantContext, bankAccountId: string): Promise<void> {
  const account = await tx.bankAccount.findFirst({ where: { id: bankAccountId, ...scope(ctx) }, select: { id: true, ledgerAccountId: true } });
  if (!account) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bank-sync:${account.id}`}))`;

  const known = await tx.bankTransaction.findMany({ where: { ...scope(ctx), bankAccountId: account.id, journalEntryId: { not: null } }, select: { journalEntryId: true } });
  const knownIds = known.map((k) => k.journalEntryId as string);
  const groups = await tx.journalLine.groupBy({
    by: ["journalEntryId"],
    where: { ...scope(ctx), ledgerAccountId: account.ledgerAccountId, ...(knownIds.length ? { journalEntryId: { notIn: knownIds } } : {}) },
    _sum: { debit: true, credit: true },
  });
  if (groups.length === 0) return;
  const entries = await tx.journalEntry.findMany({
    where: { id: { in: groups.map((g) => g.journalEntryId) }, ...scope(ctx) },
    select: { id: true, date: true, memo: true, entryNo: true, source: true, sourceType: true, sourceId: true },
  });
  const byId = new Map(entries.map((e) => [e.id, e]));
  const rows = groups
    .map((g) => {
      const e = byId.get(g.journalEntryId);
      const amount = D(g._sum.debit ?? 0).minus(D(g._sum.credit ?? 0));
      if (!e || amount.isZero()) return null;
      return {
        organizationId: ctx.organizationId,
        bankAccountId: account.id,
        date: e.date,
        type: typeFor(e.source, amount),
        amount: amount.toFixed(4),
        description: e.memo,
        reference: e.entryNo,
        sourceType: e.sourceType,
        sourceId: e.sourceId,
        journalEntryId: e.id,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  if (rows.length) await tx.bankTransaction.createMany({ data: rows });
}

export const syncAccount = (ctx: TenantContext, bankAccountId: string) => db.$transaction((tx) => syncBankTransactions(tx, ctx, bankAccountId));

/**
 * The account register: every movement in a window with a running balance.
 * The opening line is the ledger balance the day before the window.
 */
export async function bankRegister(ctx: TenantContext, bankAccountId: string, range: { from: Date; to: Date }) {
  await syncAccount(ctx, bankAccountId);
  const account = await db.bankAccount.findFirst({ where: { id: bankAccountId, ...scope(ctx) }, select: { ledgerAccountId: true } });
  if (!account) return { opening: D(0), rows: [] };
  const [before, txns] = await Promise.all([
    db.journalLine.aggregate({ where: { ...scope(ctx), ledgerAccountId: account.ledgerAccountId, date: { lt: range.from } }, _sum: { debit: true, credit: true } }),
    db.bankTransaction.findMany({
      where: { ...scope(ctx), bankAccountId, date: { gte: range.from, lte: range.to } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      include: { reconciliation: { select: { id: true, statementDate: true } } },
    }),
  ]);
  const opening = D(before._sum.debit ?? 0).minus(D(before._sum.credit ?? 0));
  let running = opening;
  const rows = txns.map((t) => {
    running = running.plus(D(t.amount));
    return { ...t, balance: running };
  });
  return { opening, rows };
}
