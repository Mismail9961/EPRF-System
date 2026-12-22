import "server-only";

import type { JournalSource, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, isZero, sub } from "@/lib/money";
import type { JournalInput, OpeningBalancesInput } from "@/lib/validations/accounts";
import { nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { buildOpeningLines } from "@/server/posting/opening";
import { type JournalLineInput, postJournal, reverseJournal, systemAccountId } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

export const JOURNAL_SORTS = ["date", "entryNo"] as const;

const clean = (v: string) => v.replace(/,/g, "").trim() || "0";

export function journalWhere(ctx: TenantContext, p: ListParams): Prisma.JournalEntryWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.status ? { source: p.status as JournalSource } : {}),
    ...(range ? { date: range } : {}),
    ...(p.extra.account ? { lines: { some: { ledgerAccountId: p.extra.account } } } : {}),
    ...(p.q
      ? { OR: [{ entryNo: { contains: p.q, mode: "insensitive" } }, { memo: { contains: p.q, mode: "insensitive" } }] }
      : {}),
  };
}

export async function listJournals(ctx: TenantContext, p: ListParams<(typeof JOURNAL_SORTS)[number]>) {
  const where = journalWhere(ctx, p);
  const orderBy: Prisma.JournalEntryOrderByWithRelationInput[] =
    p.sort === "entryNo" ? [{ entryNo: p.dir }] : [{ date: p.dir }, { createdAt: p.dir }];
  const [rows, total] = await Promise.all([
    db.journalEntry.findMany({
      where,
      orderBy,
      ...paginate(p),
      include: {
        postedBy: { select: { name: true } },
        reversedBy: { select: { id: true, entryNo: true } },
      },
    }),
    db.journalEntry.count({ where }),
  ]);
  const sums = await db.journalLine.groupBy({
    by: ["journalEntryId"],
    where: { ...scope(ctx), journalEntryId: { in: rows.map((r) => r.id) } },
    _sum: { debit: true },
  });
  const amount = new Map(sums.map((s) => [s.journalEntryId, D(s._sum.debit ?? 0)]));
  return { rows: rows.map((r) => ({ ...r, amount: amount.get(r.id) ?? D(0) })), total };
}

export async function getJournal(ctx: TenantContext, id: string) {
  const entry = await db.journalEntry.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          ledgerAccount: { select: { id: true, code: true, name: true } },
          party: { select: { id: true, name: true, type: true } },
        },
      },
      postedBy: { select: { name: true } },
      reverses: { select: { id: true, entryNo: true } },
      reversedBy: { select: { id: true, entryNo: true } },
    },
  });
  if (!entry) throw new NotFoundError("Journal entry");
  return entry;
}

function toLines(input: JournalInput["lines"]): JournalLineInput[] {
  return input.map((l) => ({
    accountId: l.accountId,
    debit: clean(l.debit),
    credit: clean(l.credit),
    description: nullable(l.description),
    partyId: nullable(l.partyId),
  }));
}

async function assertParties(tx: Prisma.TransactionClient, ctx: TenantContext, lines: JournalLineInput[]) {
  const ids = [...new Set(lines.map((l) => l.partyId).filter((v): v is string => !!v))];
  if (ids.length === 0) return;
  const found = await tx.party.count({ where: { ...scope(ctx), id: { in: ids } } });
  if (found !== ids.length) throw new NotFoundError("Customer or supplier on a journal line");
}

export async function createManualJournal(ctx: TenantContext, input: JournalInput) {
  return db.$transaction(async (tx) => {
    const lines = toLines(input.lines);
    await assertParties(tx, ctx, lines);
    const posted = await postJournal(tx, ctx, {
      date: parseDate(input.date),
      source: "MANUAL",
      memo: nullable(input.memo),
      lines,
    });
    await recordAudit(ctx, { action: "POST", entity: "JournalEntry", entityId: posted.id, after: { ...input }, summary: `Posted journal ${posted.entryNo}` }, tx);
    return posted;
  });
}

/**
 * Manual journals and opening balances are reversed here. Entries from a
 * document are reversed by voiding that document, so the two never disagree.
 */
export async function reverseManualJournal(ctx: TenantContext, input: { id: string; date: string; reason: string }) {
  return db.$transaction(async (tx) => {
    const entry = await tx.journalEntry.findFirst({ where: { id: input.id, ...scope(ctx) }, select: { id: true, entryNo: true, source: true, isReversal: true } });
    if (!entry) throw new NotFoundError("Journal entry");
    if (entry.isReversal) throw new ConflictError("A reversal cannot itself be reversed. Post a new journal instead.");
    if (entry.source !== "MANUAL" && entry.source !== "OPENING_BALANCE") {
      throw new ConflictError("This entry was posted by a document. Void the document to reverse it.");
    }
    const reversal = await reverseJournal(tx, ctx, entry.id, {
      date: parseDate(input.date),
      memo: `Reversal of ${entry.entryNo}: ${input.reason}`,
    });
    await recordAudit(ctx, { action: "VOID", entity: "JournalEntry", entityId: entry.id, after: { reversal: reversal.entryNo, reason: input.reason }, summary: `Reversed ${entry.entryNo} with ${reversal.entryNo}: ${input.reason}` }, tx);
    return reversal;
  });
}

// ---------------------------------------------------------------------------
// Opening balances (PLAN.md D20)
// ---------------------------------------------------------------------------

/** Sub-ledger accounts get their opening balances elsewhere, so aging and stock stay right. */
export const OPENING_EXCLUDED = ["ACCOUNTS_RECEIVABLE", "ACCOUNTS_PAYABLE", "INVENTORY", "OPENING_BALANCE_EQUITY"] as const;
const OPENING_SOURCE_TYPE = "OpeningBalances";

export async function currentOpeningBalances(ctx: TenantContext) {
  const entry = await db.journalEntry.findFirst({
    where: { ...scope(ctx), source: "OPENING_BALANCE", sourceType: OPENING_SOURCE_TYPE, isReversal: false, reversedBy: null },
    orderBy: { createdAt: "desc" },
    include: { lines: { select: { ledgerAccountId: true, debit: true, credit: true } } },
  });
  return entry;
}

export async function saveOpeningBalances(ctx: TenantContext, input: OpeningBalancesInput) {
  return db.$transaction(async (tx) => {
    const date = parseDate(input.date);
    const obe = await systemAccountId(tx, ctx.organizationId, "OPENING_BALANCE_EQUITY");

    const excluded = await tx.ledgerAccount.findMany({
      where: { ...scope(ctx), systemKey: { in: [...OPENING_EXCLUDED] } },
      select: { id: true, name: true },
    });
    const excludedIds = new Map(excluded.map((a) => [a.id, a.name]));

    for (const l of input.lines) {
      const name = excludedIds.get(l.accountId);
      if (name && !isZero(sub(clean(l.debit), clean(l.credit)))) {
        throw new ConflictError(`${name} gets its opening balance from customers, suppliers or items, not here.`);
      }
    }
    const lines = buildOpeningLines(input.lines, obe);

    // Replacing: reverse the previous set on its own date, then post the new one.
    const previous = await tx.journalEntry.findFirst({
      where: { ...scope(ctx), source: "OPENING_BALANCE", sourceType: OPENING_SOURCE_TYPE, isReversal: false, reversedBy: null },
      select: { id: true, entryNo: true },
    });
    if (previous) await reverseJournal(tx, ctx, previous.id, { memo: `Replaced opening balances ${previous.entryNo}` });

    if (lines.length === 0) {
      await recordAudit(ctx, { action: "UPDATE", entity: "OpeningBalances", entityId: ctx.organizationId, summary: "Cleared opening balances" }, tx);
      return { entryNo: null as string | null };
    }

    const posted = await postJournal(tx, ctx, {
      date,
      source: "OPENING_BALANCE",
      sourceType: OPENING_SOURCE_TYPE,
      memo: `Opening balances as at ${input.date}`,
      lines,
    });
    await recordAudit(ctx, { action: "POST", entity: "OpeningBalances", entityId: posted.id, after: { ...input }, summary: `Posted opening balances ${posted.entryNo}` }, tx);
    return { entryNo: posted.entryNo as string | null };
  });
}
