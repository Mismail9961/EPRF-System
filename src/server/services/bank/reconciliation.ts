import "server-only";

import { randomUUID } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { D, type Decimal, toDbString } from "@/lib/money";
import type { BankEntryInput, StartReconciliationInput, StatementImportInput } from "@/lib/validations/bank";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { postJournal } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

import { bankBalances } from "./accounts";
import { syncBankTransactions } from "./transactions";

type Tx = Prisma.TransactionClient;
const sum = (rows: { amount: Prisma.Decimal }[]): Decimal => rows.reduce((s, r) => s.plus(D(r.amount)), D(0));

export async function listReconciliations(ctx: TenantContext, bankAccountId?: string) {
  return db.reconciliation.findMany({
    where: { ...scope(ctx), ...(bankAccountId ? { bankAccountId } : {}) },
    orderBy: [{ statementDate: "desc" }, { createdAt: "desc" }],
    take: 100,
    include: { bankAccount: { select: { id: true, name: true } }, completedBy: { select: { name: true } }, _count: { select: { transactions: true } } },
  });
}

/** Opening = the closing statement balance of the last completed reconciliation. */
async function lastCompleted(tx: Tx, ctx: TenantContext, bankAccountId: string) {
  return tx.reconciliation.findFirst({ where: { ...scope(ctx), bankAccountId, status: "COMPLETED" }, orderBy: [{ statementDate: "desc" }, { completedAt: "desc" }] });
}

export async function startReconciliation(ctx: TenantContext, input: StartReconciliationInput) {
  return db.$transaction(async (tx) => {
    const account = await tx.bankAccount.findFirst({ where: { id: input.bankAccountId, ...scope(ctx) }, select: { id: true, name: true } });
    if (!account) throw new NotFoundError("Bank account");
    const open = await tx.reconciliation.findFirst({ where: { ...scope(ctx), bankAccountId: account.id, status: "IN_PROGRESS" }, select: { id: true } });
    if (open) throw new ConflictError(`${account.name} already has a reconciliation in progress. Finish or discard it first.`);
    const statementDate = parseDate(input.statementDate);
    const previous = await lastCompleted(tx, ctx, account.id);
    if (previous && statementDate <= previous.statementDate) throw new ValidationError("The statement date must be after the last completed reconciliation.", { statementDate: ["After the last reconciled statement."] });
    await syncBankTransactions(tx, ctx, account.id);
    const rec = await tx.reconciliation.create({
      data: { ...scope(ctx), bankAccountId: account.id, statementDate, statementBalance: toDbString(D(decimalString(input.statementBalance))), openingBalance: previous ? previous.statementBalance : "0" },
    });
    await recordAudit(ctx, { action: "CREATE", entity: "Reconciliation", entityId: rec.id, summary: `Started reconciling ${account.name} to ${input.statementDate}` }, tx);
    return { id: rec.id };
  });
}

/** The working view: candidates up to the statement date, what is ticked, and the difference. */
export async function getReconciliation(ctx: TenantContext, id: string) {
  const rec = await db.reconciliation.findFirst({ where: { id, ...scope(ctx) }, include: { bankAccount: true, completedBy: { select: { name: true } } } });
  if (!rec) throw new NotFoundError("Reconciliation");
  if (rec.status === "IN_PROGRESS") await db.$transaction((tx) => syncBankTransactions(tx, ctx, rec.bankAccountId));
  const transactions = await db.bankTransaction.findMany({
    where: rec.status === "COMPLETED" ? { ...scope(ctx), reconciliationId: rec.id } : { ...scope(ctx), bankAccountId: rec.bankAccountId, date: { lte: rec.statementDate }, OR: [{ reconciliationId: null, clearedDate: null }, { reconciliationId: rec.id }] },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  const ticked = transactions.filter((t) => t.reconciliationId === rec.id);
  const cleared = D(rec.openingBalance).plus(sum(ticked));
  const book = (await bankBalances(ctx, [rec.bankAccount.ledgerAccountId], rec.statementDate)).get(rec.bankAccount.ledgerAccountId) ?? D(0);
  const statementLines = await db.statementLine.findMany({ where: { ...scope(ctx), bankAccountId: rec.bankAccountId, date: { lte: rec.statementDate }, ...(rec.status === "COMPLETED" ? { matchedId: { in: ticked.map((t) => t.id) } } : {}) }, orderBy: [{ date: "asc" }, { createdAt: "asc" }], take: 2000 });
  return {
    rec,
    transactions,
    statementLines: rec.status === "COMPLETED" ? statementLines : statementLines.filter((l) => !l.matchedId || ticked.some((t) => t.id === l.matchedId)),
    opening: D(rec.openingBalance),
    cleared,
    book,
    difference: D(rec.statementBalance).minus(cleared),
    deposits: sum(ticked.filter((t) => D(t.amount).greaterThan(0))),
    withdrawals: sum(ticked.filter((t) => D(t.amount).lessThan(0))).negated(),
  };
}

async function inProgress(tx: Tx, ctx: TenantContext, id: string) {
  const rec = await tx.reconciliation.findFirst({ where: { id, ...scope(ctx) } });
  if (!rec) throw new NotFoundError("Reconciliation");
  if (rec.status !== "IN_PROGRESS") throw new ConflictError("This reconciliation is completed. Reopen it to change it.");
  return rec;
}

export async function setCleared(ctx: TenantContext, input: { reconciliationId: string; transactionIds: string[]; cleared: boolean }) {
  return db.$transaction(async (tx) => {
    const rec = await inProgress(tx, ctx, input.reconciliationId);
    const where: Prisma.BankTransactionWhereInput = input.cleared
      ? { ...scope(ctx), id: { in: input.transactionIds }, bankAccountId: rec.bankAccountId, date: { lte: rec.statementDate }, reconciliationId: null, clearedDate: null }
      : { ...scope(ctx), id: { in: input.transactionIds }, reconciliationId: rec.id };
    const { count } = await tx.bankTransaction.updateMany({ where, data: { reconciliationId: input.cleared ? rec.id : null } });
    return { count };
  });
}

/** Lock in a reconciliation once the cleared balance equals the statement. */
export async function completeReconciliation(ctx: TenantContext, id: string) {
  const view = await getReconciliation(ctx, id);
  if (view.rec.status !== "IN_PROGRESS") throw new ConflictError("This reconciliation is already completed.");
  if (!view.difference.isZero()) throw new ConflictError(`The cleared balance is ${view.difference.abs().toFixed(2)} ${view.difference.isPositive() ? "below" : "above"} the statement. Tick or record what is missing first.`);
  return db.$transaction(async (tx) => {
    await tx.bankTransaction.updateMany({ where: { ...scope(ctx), reconciliationId: id }, data: { clearedDate: view.rec.statementDate } });
    await tx.reconciliation.update({ where: { id }, data: { status: "COMPLETED", completedAt: new Date(), completedById: ctx.userId, bookBalance: toDbString(view.book), difference: "0" } });
    await recordAudit(ctx, { action: "APPROVE", entity: "Reconciliation", entityId: id, after: { statementBalance: view.rec.statementBalance.toString(), book: view.book.toString() }, summary: `Reconciled ${view.rec.bankAccount.name} to ${view.rec.statementDate.toISOString().slice(0, 10)}` }, tx);
    return { id };
  });
}

/** Only the latest completed reconciliation of an account can be reopened, so openings stay consistent. */
export async function reopenReconciliation(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const rec = await tx.reconciliation.findFirst({ where: { id, ...scope(ctx) } });
    if (!rec) throw new NotFoundError("Reconciliation");
    if (rec.status !== "COMPLETED") throw new ConflictError("This reconciliation is still in progress.");
    const latest = await lastCompleted(tx, ctx, rec.bankAccountId);
    if (latest?.id !== rec.id) throw new ConflictError("Only the most recent reconciliation can be reopened.");
    const open = await tx.reconciliation.findFirst({ where: { ...scope(ctx), bankAccountId: rec.bankAccountId, status: "IN_PROGRESS" }, select: { id: true } });
    if (open) throw new ConflictError("Discard the reconciliation in progress first.");
    await tx.bankTransaction.updateMany({ where: { ...scope(ctx), reconciliationId: id }, data: { clearedDate: null } });
    await tx.reconciliation.update({ where: { id }, data: { status: "IN_PROGRESS", completedAt: null, completedById: null } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Reconciliation", entityId: id, summary: "Reopened a completed reconciliation" }, tx);
    return { id };
  });
}

/** Discard a reconciliation in progress: it posts nothing, so the row goes and its ticks are released. */
export async function discardReconciliation(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const rec = await inProgress(tx, ctx, id);
    await tx.bankTransaction.updateMany({ where: { ...scope(ctx), reconciliationId: rec.id }, data: { reconciliationId: null } });
    await tx.reconciliation.delete({ where: { id: rec.id } });
    await recordAudit(ctx, { action: "DELETE", entity: "Reconciliation", entityId: rec.id, summary: "Discarded a reconciliation in progress" }, tx);
    return { id };
  });
}

// ---------------------------------------------------------------------------
// Statement import and matching
// ---------------------------------------------------------------------------

export async function importStatement(ctx: TenantContext, input: StatementImportInput) {
  return db.$transaction(async (tx) => {
    const account = await tx.bankAccount.findFirst({ where: { id: input.bankAccountId, ...scope(ctx) }, select: { id: true, name: true } });
    if (!account) throw new NotFoundError("Bank account");
    // Skip rows already imported (same date, amount and description), so re-importing an overlapping file is safe.
    const dates = input.rows.map((r) => parseDate(r.date));
    const existing = await tx.statementLine.findMany({
      where: { ...scope(ctx), bankAccountId: account.id, date: { gte: new Date(Math.min(...dates.map(Number))), lte: new Date(Math.max(...dates.map(Number))) } },
      select: { date: true, amount: true, description: true },
    });
    const key = (date: Date, amount: string, description: string) => `${date.toISOString().slice(0, 10)}|${D(amount).toFixed(4)}|${description.trim().toLowerCase()}`;
    const seen = new Set(existing.map((e) => key(e.date, e.amount.toString(), e.description)));
    const batch = randomUUID();
    const fresh = input.rows.filter((r) => {
      const k = key(parseDate(r.date), decimalString(r.amount), r.description);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (fresh.length) {
      await tx.statementLine.createMany({
        data: fresh.map((r) => ({ organizationId: ctx.organizationId, bankAccountId: account.id, date: parseDate(r.date), description: r.description || "(no description)", reference: nullable(r.reference), amount: toDbString(D(decimalString(r.amount))), importBatchId: batch })),
      });
    }
    await recordAudit(ctx, { action: "IMPORT", entity: "StatementLine", entityId: batch, after: { rows: fresh.length, skipped: input.rows.length - fresh.length }, summary: `Imported ${fresh.length} statement lines into ${account.name}` }, tx);
    return { imported: fresh.length, skipped: input.rows.length - fresh.length };
  });
}

/** Tie a statement line to a book transaction; inside a reconciliation the transaction is ticked as well. */
async function linkMatch(tx: Tx, ctx: TenantContext, line: { id: string; bankAccountId: string; amount: Prisma.Decimal }, txnId: string) {
  const txn = await tx.bankTransaction.findFirst({ where: { id: txnId, ...scope(ctx), bankAccountId: line.bankAccountId } });
  if (!txn) throw new NotFoundError("Bank transaction");
  if (!D(txn.amount).equals(D(line.amount))) throw new ConflictError("The amounts differ, so these cannot be matched.");
  const taken = await tx.statementLine.findFirst({ where: { ...scope(ctx), matchedType: "BankTransaction", matchedId: txn.id }, select: { id: true } });
  if (taken) throw new ConflictError("That transaction is already matched to another statement line.");
  await tx.statementLine.update({ where: { id: line.id }, data: { matchedType: "BankTransaction", matchedId: txn.id } });
  if (!txn.clearedDate && !txn.reconciliationId) {
    const rec = await tx.reconciliation.findFirst({ where: { ...scope(ctx), bankAccountId: line.bankAccountId, status: "IN_PROGRESS", statementDate: { gte: txn.date } }, select: { id: true } });
    if (rec) await tx.bankTransaction.update({ where: { id: txn.id }, data: { reconciliationId: rec.id } });
  }
}

export async function matchStatementLine(ctx: TenantContext, statementLineId: string, transactionId: string) {
  return db.$transaction(async (tx) => {
    const line = await tx.statementLine.findFirst({ where: { id: statementLineId, ...scope(ctx) } });
    if (!line) throw new NotFoundError("Statement line");
    if (line.matchedId) throw new ConflictError("This statement line is already matched.");
    await linkMatch(tx, ctx, line, transactionId);
    return { id: line.id };
  });
}

export async function unmatchStatementLine(ctx: TenantContext, statementLineId: string) {
  const line = await db.statementLine.findFirst({ where: { id: statementLineId, ...scope(ctx) } });
  if (!line) throw new NotFoundError("Statement line");
  await db.statementLine.update({ where: { id: line.id }, data: { matchedType: null, matchedId: null } });
  return { id: line.id };
}

/** Match each open statement line to the one unmatched book transaction of the same amount within five days. */
export async function autoMatch(ctx: TenantContext, bankAccountId: string) {
  return db.$transaction(async (tx) => {
    await syncBankTransactions(tx, ctx, bankAccountId);
    const lines = await tx.statementLine.findMany({ where: { ...scope(ctx), bankAccountId, matchedId: null }, orderBy: { date: "asc" } });
    if (lines.length === 0) return { matched: 0 };
    const usedIds = new Set((await tx.statementLine.findMany({ where: { ...scope(ctx), bankAccountId, matchedType: "BankTransaction" }, select: { matchedId: true } })).map((l) => l.matchedId as string));
    const candidates = (await tx.bankTransaction.findMany({ where: { ...scope(ctx), bankAccountId, clearedDate: null }, orderBy: { date: "asc" } })).filter((t) => !usedIds.has(t.id));
    const DAY = 86_400_000;
    let matched = 0;
    for (const line of lines) {
      const hits = candidates.filter((t) => !usedIds.has(t.id) && D(t.amount).equals(D(line.amount)) && Math.abs(t.date.getTime() - line.date.getTime()) <= 5 * DAY);
      // Ambiguous: two equal amounts in the window. Leave it for a person.
      const [hit] = hits;
      if (hits.length !== 1 || !hit) continue;
      await linkMatch(tx, ctx, line, hit.id);
      usedIds.add(hit.id);
      matched++;
    }
    return { matched };
  });
}

/** Deletes unmatched imported lines; matched ones stay as the audit trail of a reconciliation. */
export async function clearUnmatchedStatementLines(ctx: TenantContext, bankAccountId: string) {
  const { count } = await db.statementLine.deleteMany({ where: { ...scope(ctx), bankAccountId, matchedId: null } });
  await recordAudit(ctx, { action: "DELETE", entity: "StatementLine", entityId: bankAccountId, summary: `Removed ${count} unmatched statement lines` });
  return { count };
}

/**
 * A line on the statement with nothing in the books — bank charges, interest,
 * a direct debit. Posts Dr account / Cr bank (money out) or Dr bank / Cr
 * account (money in), and matches the statement line when one is given.
 */
export async function recordBankEntry(ctx: TenantContext, input: BankEntryInput) {
  return db.$transaction(async (tx) => {
    const account = await tx.bankAccount.findFirst({ where: { id: input.bankAccountId, ...scope(ctx) } });
    if (!account) throw new NotFoundError("Bank account");
    if (account.currency !== ctx.baseCurrency) throw new ValidationError(`Record entries on a ${account.currency} account as a journal at the bank's rate.`);
    const counter = await tx.ledgerAccount.findFirst({ where: { id: input.accountId, ...scope(ctx), isActive: true, NOT: { id: account.ledgerAccountId } }, select: { id: true, name: true } });
    if (!counter) throw new ValidationError("Choose the account this entry belongs to.", { accountId: ["Choose an account."] });
    const amount = D(decimalString(input.amount));
    const value = toDbString(amount.abs());
    const inbound = amount.isPositive();
    const memo = input.description || (inbound ? "Bank receipt" : "Bank charge");
    const posted = await postJournal(tx, ctx, {
      date: parseDate(input.date),
      source: "MANUAL",
      sourceType: "BankAccount",
      sourceId: account.id,
      memo: `${account.name}: ${memo}`,
      lines: [
        { accountId: account.ledgerAccountId, ...(inbound ? { debit: value } : { credit: value }), description: memo },
        { accountId: counter.id, ...(inbound ? { credit: value } : { debit: value }), description: memo },
      ],
    });
    await syncBankTransactions(tx, ctx, account.id);
    if (input.statementLineId) {
      const line = await tx.statementLine.findFirst({ where: { id: input.statementLineId, ...scope(ctx), bankAccountId: account.id, matchedId: null } });
      const txn = await tx.bankTransaction.findFirst({ where: { ...scope(ctx), journalEntryId: posted.id, bankAccountId: account.id }, select: { id: true } });
      if (line && txn) await linkMatch(tx, ctx, line, txn.id);
    }
    await recordAudit(ctx, { action: "POST", entity: "BankAccount", entityId: account.id, after: { entry: posted.entryNo, amount: amount.toString(), account: counter.name }, summary: `Recorded ${memo} of ${amount.abs().toFixed(2)} on ${account.name} (${posted.entryNo})` }, tx);
    return { id: posted.id, entryNo: posted.entryNo };
  });
}

/** Imported lines for an account, each with the book transaction it is matched to and candidates for the rest. */
export async function listStatementLines(ctx: TenantContext, bankAccountId: string, filter: "all" | "unmatched" | "matched" = "all") {
  await db.$transaction((tx) => syncBankTransactions(tx, ctx, bankAccountId));
  const lines = await db.statementLine.findMany({
    where: { ...scope(ctx), bankAccountId, ...(filter === "unmatched" ? { matchedId: null } : filter === "matched" ? { matchedId: { not: null } } : {}) },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 500,
  });
  const matchedIds = lines.map((l) => l.matchedId).filter((x): x is string => Boolean(x));
  const used = new Set((await db.statementLine.findMany({ where: { ...scope(ctx), bankAccountId, matchedType: "BankTransaction" }, select: { matchedId: true } })).map((l) => l.matchedId as string));
  const [matched, open] = await Promise.all([
    db.bankTransaction.findMany({ where: { ...scope(ctx), id: { in: matchedIds } } }),
    db.bankTransaction.findMany({ where: { ...scope(ctx), bankAccountId, clearedDate: null }, orderBy: { date: "asc" }, take: 2000 }),
  ]);
  const byId = new Map(matched.map((t) => [t.id, t]));
  const free = open.filter((t) => !used.has(t.id));
  return lines.map((l) => ({
    ...l,
    match: l.matchedId ? (byId.get(l.matchedId) ?? null) : null,
    // Same amount, nearest date first: what a person would check.
    candidates: l.matchedId
      ? []
      : free
          .filter((t) => D(t.amount).equals(D(l.amount)))
          .sort((a, b) => Math.abs(a.date.getTime() - l.date.getTime()) - Math.abs(b.date.getTime() - l.date.getTime()))
          .slice(0, 5),
  }));
}

/** Accounts a bank entry can post against: anything active except bank and cash accounts themselves. */
export async function bankEntryAccountOptions(ctx: TenantContext) {
  const rows = await db.ledgerAccount.findMany({
    // systemKey is nullable and SQL NOT IN drops nulls, so they are kept explicitly.
    where: {
      ...scope(ctx),
      isActive: true,
      AND: [
        { subType: { notIn: ["BANK", "CASH"] } },
        { OR: [{ systemKey: null }, { systemKey: { notIn: ["ACCOUNTS_RECEIVABLE", "ACCOUNTS_PAYABLE"] } }] },
      ],
    },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, type: true },
  });
  const GROUP: Record<string, string> = { EXPENSE: "Expenses", INCOME: "Income", ASSET: "Assets", LIABILITY: "Liabilities", EQUITY: "Equity" };
  return rows.map((r) => ({ value: r.id, label: `${r.code} ${r.name}`, group: GROUP[r.type] ?? r.type }));
}
