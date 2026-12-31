import "server-only";

import type {
  Prisma,
  JournalSource,
  SystemAccount,
} from "@/generated/prisma/client";
import {
  D,
  type Numericish,
  add,
  eq,
  isNegative,
  isZero,
  toDbString,
  toLedger,
} from "@/lib/money";
import {
  ConflictError,
  NotFoundError,
  PeriodLockedError,
  UnbalancedJournalError,
} from "@/lib/errors";
import { nextNumber } from "@/server/services/numbering";
import type { TenantContext } from "@/server/tenant";

export type Tx = Prisma.TransactionClient;

/**
 * THE posting engine (PLAN.md §5).
 *
 * This is the only module in Ledgerly that writes `JournalLine`. Every posted
 * document calls `postJournal` inside its own transaction, so the document and
 * its journal commit or fail together.
 */

export interface JournalLineInput {
  accountId: string;
  debit?: Numericish;
  credit?: Numericish;
  description?: string | null;
  partyId?: string | null;
  jobId?: string | null;
  taxRateId?: string | null;
  employeeId?: string | null;
}

export interface PostJournalInput {
  date: Date;
  source: JournalSource;
  sourceType?: string | null;
  sourceId?: string | null;
  memo?: string | null;
  lines: readonly JournalLineInput[];
  /** Supply to reuse a number; otherwise one is claimed from the JOURNAL series. */
  entryNo?: string;
}

export interface PostedJournal {
  id: string;
  entryNo: string;
}

/** Normalise a date to the UTC midnight the `@db.Date` columns store. */
export function toDateOnly(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

/**
 * Invariant 3: a posting cannot land in a locked period, and must fall inside
 * an OPEN fiscal year if any fiscal year covers it.
 */
export async function assertPeriodOpen(
  tx: Tx,
  organizationId: string,
  date: Date,
): Promise<void> {
  const day = toDateOnly(date);

  const lock = await tx.periodLock.findFirst({
    where: { organizationId, lockedThrough: { gte: day } },
    orderBy: { lockedThrough: "desc" },
    select: { lockedThrough: true },
  });

  if (lock) {
    throw new PeriodLockedError(
      day.toISOString().slice(0, 10),
      lock.lockedThrough.toISOString().slice(0, 10),
    );
  }

  const fiscalYear = await tx.fiscalYear.findFirst({
    where: { organizationId, startDate: { lte: day }, endDate: { gte: day } },
    select: { name: true, status: true },
  });

  if (fiscalYear && fiscalYear.status === "CLOSED") {
    throw new ConflictError(
      `Fiscal year ${fiscalYear.name} is closed. Reopen it in Settings to post on this date.`,
    );
  }
}

interface PreparedLine {
  accountId: string;
  debit: string;
  credit: string;
  description: string | null;
  partyId: string | null;
  jobId: string | null;
  taxRateId: string | null;
  employeeId: string | null;
}

/**
 * Invariants 1 and 2: every line carries exactly one non-zero, non-negative
 * side, and debits equal credits to 4 decimal places.
 */
export function prepareLines(lines: readonly JournalLineInput[]): {
  prepared: PreparedLine[];
  totalDebit: string;
  totalCredit: string;
} {
  if (lines.length < 2) {
    throw new UnbalancedJournalError("0.0000", "0.0000");
  }

  let totalDebit = D(0);
  let totalCredit = D(0);
  const prepared: PreparedLine[] = [];

  lines.forEach((line, index) => {
    const debit = toLedger(line.debit ?? 0);
    const credit = toLedger(line.credit ?? 0);

    if (isNegative(debit) || isNegative(credit)) {
      throw new ConflictError(
        `Journal line ${index + 1} has a negative amount. Swap the debit and credit instead.`,
      );
    }
    if (!isZero(debit) && !isZero(credit)) {
      throw new ConflictError(
        `Journal line ${index + 1} has both a debit and a credit. A line carries one or the other.`,
      );
    }
    if (isZero(debit) && isZero(credit)) {
      throw new ConflictError(`Journal line ${index + 1} has no amount.`);
    }

    totalDebit = add(totalDebit, debit);
    totalCredit = add(totalCredit, credit);

    prepared.push({
      accountId: line.accountId,
      debit: toDbString(debit),
      credit: toDbString(credit),
      description: line.description ?? null,
      partyId: line.partyId ?? null,
      jobId: line.jobId ?? null,
      taxRateId: line.taxRateId ?? null,
      employeeId: line.employeeId ?? null,
    });
  });

  const debitTotal = toLedger(totalDebit);
  const creditTotal = toLedger(totalCredit);

  if (!eq(debitTotal, creditTotal)) {
    throw new UnbalancedJournalError(toDbString(debitTotal), toDbString(creditTotal));
  }

  return {
    prepared,
    totalDebit: toDbString(debitTotal),
    totalCredit: toDbString(creditTotal),
  };
}

/** Post a balanced journal. Throws rather than writing anything unbalanced. */
export async function postJournal(
  tx: Tx,
  ctx: TenantContext,
  input: PostJournalInput,
): Promise<PostedJournal> {
  const date = toDateOnly(input.date);
  await assertPeriodOpen(tx, ctx.organizationId, date);

  const { prepared } = prepareLines(input.lines);

  const accountIds = [...new Set(prepared.map((l) => l.accountId))];
  const validAccounts = await tx.ledgerAccount.count({
    where: { organizationId: ctx.organizationId, id: { in: accountIds } },
  });
  if (validAccounts !== accountIds.length) {
    throw new NotFoundError("One or more ledger accounts in this journal");
  }

  const entryNo =
    input.entryNo ?? (await nextNumber(tx, ctx.organizationId, "JOURNAL", date));

  const entry = await tx.journalEntry.create({
    data: {
      organizationId: ctx.organizationId,
      entryNo,
      date,
      memo: input.memo ?? null,
      source: input.source,
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      postedById: ctx.userId,
      lines: {
        create: prepared.map((line, index) => ({
          organizationId: ctx.organizationId,
          lineNo: index + 1,
          ledgerAccountId: line.accountId,
          debit: line.debit,
          credit: line.credit,
          description: line.description,
          partyId: line.partyId,
          jobId: line.jobId,
          taxRateId: line.taxRateId,
          employeeId: line.employeeId,
          date,
        })),
      },
    },
    select: { id: true, entryNo: true },
  });

  return entry;
}

/**
 * Invariant 5: nothing posted is deleted. Voiding writes the mirror image of
 * the original entry and links the two together.
 */
export async function reverseJournal(
  tx: Tx,
  ctx: TenantContext,
  journalEntryId: string,
  options: { date?: Date; memo?: string } = {},
): Promise<PostedJournal> {
  const original = await tx.journalEntry.findFirst({
    where: { id: journalEntryId, organizationId: ctx.organizationId },
    include: { lines: { orderBy: { lineNo: "asc" } }, reversedBy: { select: { id: true, entryNo: true } } },
  });

  if (!original) throw new NotFoundError("Journal entry");
  if (original.reversedBy) {
    throw new ConflictError(
      `This entry was already reversed by ${original.reversedBy.entryNo}.`,
    );
  }

  const date = toDateOnly(options.date ?? original.date);
  await assertPeriodOpen(tx, ctx.organizationId, date);

  const entryNo = await nextNumber(tx, ctx.organizationId, "JOURNAL", date);

  const reversal = await tx.journalEntry.create({
    data: {
      organizationId: ctx.organizationId,
      entryNo,
      date,
      memo: options.memo ?? `Reversal of ${original.entryNo}`,
      source: "REVERSAL",
      sourceType: original.sourceType,
      sourceId: original.sourceId,
      isReversal: true,
      reversesId: original.id,
      postedById: ctx.userId,
      lines: {
        // Debits become credits and vice versa — the mirror image.
        create: original.lines.map((line, index) => ({
          organizationId: ctx.organizationId,
          lineNo: index + 1,
          ledgerAccountId: line.ledgerAccountId,
          debit: line.credit,
          credit: line.debit,
          description: line.description,
          partyId: line.partyId,
          jobId: line.jobId,
          taxRateId: line.taxRateId,
          employeeId: line.employeeId,
          date,
        })),
      },
    },
    select: { id: true, entryNo: true },
  });

  return reversal;
}

/** Look up a system account by its stable handle. */
export async function systemAccountId(
  tx: Tx,
  organizationId: string,
  key: SystemAccount,
): Promise<string> {
  const account = await tx.ledgerAccount.findFirst({
    where: { organizationId, systemKey: key },
    select: { id: true },
  });
  if (!account) {
    throw new NotFoundError(
      `System account ${key} (seeded at signup — check the Chart of Accounts)`,
    );
  }
  return account.id;
}

/** Resolve several system accounts in one query. */
export async function systemAccountIds<K extends SystemAccount>(
  tx: Tx,
  organizationId: string,
  keys: readonly K[],
): Promise<Record<K, string>> {
  const accounts = await tx.ledgerAccount.findMany({
    where: { organizationId, systemKey: { in: [...keys] } },
    select: { id: true, systemKey: true },
  });

  const result = {} as Record<K, string>;
  for (const account of accounts) {
    if (account.systemKey) result[account.systemKey as K] = account.id;
  }
  for (const key of keys) {
    if (!result[key]) throw new NotFoundError(`System account ${key}`);
  }
  return result;
}

/**
 * Removes a whole company's ledger, as part of deleting the company from
 * Ledgerly Admin (PLAN.md D48) and nowhere else. It is not a void: the
 * company itself is going, so there is nothing left to balance. Lives here
 * because this module is the only writer of JournalLine.
 */
export async function purgeCompanyLedger(tx: Tx, organizationId: string): Promise<number> {
  // Lines first: they hold the accounts. The entries go with the company itself.
  const lines = await tx.journalLine.deleteMany({ where: { organizationId } });
  return lines.count;
}
