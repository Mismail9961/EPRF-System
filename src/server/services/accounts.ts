import "server-only";

import type { AccountType, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { D, type Decimal } from "@/lib/money";
import type { AccountInput } from "@/lib/validations/accounts";
import { nullable } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { type TenantContext, scope } from "@/server/tenant";

/** Assets and expenses carry debit balances; the rest carry credit balances. */
export function isDebitNature(type: AccountType): boolean {
  return type === "ASSET" || type === "EXPENSE";
}

/** Signed balance on the account's natural side. */
export function naturalBalance(type: AccountType, debit: Decimal, credit: Decimal): Decimal {
  return isDebitNature(type) ? debit.minus(credit) : credit.minus(debit);
}

type Totals = Map<string, { debit: Decimal; credit: Decimal }>;

/** Σ debit and Σ credit per account, read from the ledger (invariant 4). */
export async function ledgerTotals(
  ctx: TenantContext,
  where: Prisma.JournalLineWhereInput = {},
): Promise<Totals> {
  const groups = await db.journalLine.groupBy({
    by: ["ledgerAccountId"],
    where: { ...scope(ctx), ...where },
    _sum: { debit: true, credit: true },
  });
  return new Map(
    groups.map((g) => [g.ledgerAccountId, { debit: D(g._sum.debit ?? 0), credit: D(g._sum.credit ?? 0) }]),
  );
}

export interface AccountRow {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  subType: string;
  systemKey: string | null;
  parentId: string | null;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  depth: number;
  hasChildren: boolean;
  /** This account's own balance. */
  balance: Decimal;
  /** Own balance plus every descendant's. */
  rollup: Decimal;
}

/** The whole chart as a depth-first tree with balances, for the COA page. */
export async function accountTree(ctx: TenantContext): Promise<AccountRow[]> {
  const [accounts, totals] = await Promise.all([
    db.ledgerAccount.findMany({ where: scope(ctx), orderBy: { code: "asc" } }),
    ledgerTotals(ctx),
  ]);

  const children = new Map<string | null, typeof accounts>();
  for (const a of accounts) {
    const key = a.parentId && accounts.some((p) => p.id === a.parentId) ? a.parentId : null;
    children.set(key, [...(children.get(key) ?? []), a]);
  }

  const out: AccountRow[] = [];
  const walk = (parentId: string | null, depth: number): Decimal => {
    let subtotal = D(0);
    for (const a of children.get(parentId) ?? []) {
      const t = totals.get(a.id);
      const own = t ? naturalBalance(a.type, t.debit, t.credit) : D(0);
      const row: AccountRow = {
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        subType: a.subType,
        systemKey: a.systemKey,
        parentId: a.parentId,
        description: a.description,
        isSystem: a.isSystem,
        isActive: a.isActive,
        depth,
        hasChildren: (children.get(a.id) ?? []).length > 0,
        balance: own,
        rollup: own,
      };
      out.push(row);
      const childTotal = walk(a.id, depth + 1);
      // Children share the parent's type (enforced on save), so they add directly.
      row.rollup = own.plus(childTotal);
      subtotal = subtotal.plus(row.rollup);
    }
    return subtotal;
  };
  walk(null, 0);
  return out;
}

/** Compact list for account pickers. */
export async function accountOptions(ctx: TenantContext, opts: { includeInactive?: boolean } = {}) {
  const rows = await db.ledgerAccount.findMany({
    where: { ...scope(ctx), ...(opts.includeInactive ? {} : { isActive: true }) },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, type: true, subType: true, systemKey: true },
  });
  return rows;
}

export async function getAccount(ctx: TenantContext, id: string) {
  const account = await db.ledgerAccount.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      parent: { select: { id: true, code: true, name: true } },
      children: { select: { id: true, code: true, name: true }, orderBy: { code: "asc" } },
      _count: { select: { journalLines: true } },
    },
  });
  if (!account) throw new NotFoundError("Account");
  const totals = await ledgerTotals(ctx, { ledgerAccountId: id });
  const t = totals.get(id) ?? { debit: D(0), credit: D(0) };
  return { ...account, totalDebit: t.debit, totalCredit: t.credit, balance: naturalBalance(account.type, t.debit, t.credit) };
}

async function assertParent(
  tx: Prisma.TransactionClient,
  ctx: TenantContext,
  input: AccountInput,
): Promise<string | null> {
  const parentId = nullable(input.parentId);
  if (!parentId) return null;
  if (parentId === input.id) throw new ConflictError("An account cannot be its own parent.");
  const parent = await tx.ledgerAccount.findFirst({ where: { id: parentId, ...scope(ctx) } });
  if (!parent) throw new NotFoundError("Parent account");
  if (parent.type !== input.type) {
    throw new ConflictError(`A sub-account must have the same type as its parent (${parent.type.toLowerCase()}).`);
  }
  // Walk up from the proposed parent: meeting this account means a cycle.
  let cursor: string | null = parent.parentId;
  for (let hops = 0; cursor && hops < 50; hops++) {
    if (cursor === input.id) throw new ConflictError("That parent is already one of this account's sub-accounts.");
    const next: { parentId: string | null } | null = await tx.ledgerAccount.findFirst({ where: { id: cursor }, select: { parentId: true } });
    cursor = next?.parentId ?? null;
  }
  return parentId;
}

function uniqueCode(error: unknown, code: string): never {
  if (error && typeof error === "object" && "code" in error && (error as { code: string }).code === "P2002") {
    throw new ConflictError(`Account code ${code} is already used.`);
  }
  throw error;
}

export async function saveAccount(ctx: TenantContext, input: AccountInput) {
  try {
    return await db.$transaction(async (tx) => {
      const parentId = await assertParent(tx, ctx, input);
      const data = {
        code: input.code,
        name: input.name,
        type: input.type,
        subType: input.subType as Prisma.LedgerAccountCreateInput["subType"],
        parentId,
        description: nullable(input.description),
      };

      if (!input.id) {
        const created = await tx.ledgerAccount.create({ data: { ...scope(ctx), ...data } });
        await recordAudit(ctx, { action: "CREATE", entity: "LedgerAccount", entityId: created.id, after: created, summary: `Added account ${created.code} ${created.name}` }, tx);
        return { id: created.id };
      }

      const before = await tx.ledgerAccount.findFirst({
        where: { id: input.id, ...scope(ctx) },
        include: { _count: { select: { journalLines: true, children: true } } },
      });
      if (!before) throw new NotFoundError("Account");
      if (before.type !== input.type) {
        if (before.isSystem) throw new ConflictError("The type of a system account cannot change; postings depend on it.");
        if (before._count.journalLines > 0) {
          throw new ConflictError("This account has postings, so its type cannot change. Create a new account and move the balance with a journal.");
        }
        if (before._count.children > 0) throw new ConflictError("Change the type of the sub-accounts first, or move them.");
      }
      const { _count: _ignored, ...beforeRow } = before;
      const after = await tx.ledgerAccount.update({ where: { id: before.id }, data });
      await recordAudit(ctx, { action: "UPDATE", entity: "LedgerAccount", entityId: after.id, before: beforeRow, after, summary: `Updated account ${after.code} ${after.name}` }, tx);
      return { id: after.id };
    });
  } catch (e) {
    uniqueCode(e, input.code);
  }
}

export async function setAccountActive(ctx: TenantContext, id: string, isActive: boolean) {
  return db.$transaction(async (tx) => {
    const before = await tx.ledgerAccount.findFirst({ where: { id, ...scope(ctx) } });
    if (!before) throw new NotFoundError("Account");
    if (!isActive) {
      if (before.isSystem) throw new ConflictError("System accounts are used by automatic postings and cannot be made inactive.");
      const t = await tx.journalLine.aggregate({ where: { ...scope(ctx), ledgerAccountId: id }, _sum: { debit: true, credit: true } });
      if (!D(t._sum.debit ?? 0).equals(D(t._sum.credit ?? 0))) {
        throw new ConflictError("This account still has a balance. Move it to another account with a journal first.");
      }
    }
    const after = await tx.ledgerAccount.update({ where: { id }, data: { isActive } });
    await recordAudit(ctx, { action: "UPDATE", entity: "LedgerAccount", entityId: id, before, after, summary: `${isActive ? "Reactivated" : "Deactivated"} account ${after.code} ${after.name}` }, tx);
    return { id };
  });
}

/** Only an account nothing refers to can be deleted; otherwise make it inactive. */
export async function deleteAccount(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const a = await tx.ledgerAccount.findFirst({
      where: { id, ...scope(ctx) },
      include: {
        _count: {
          select: {
            journalLines: true, children: true, bankAccounts: true, itemsIncome: true, itemsExpense: true,
            itemsInventory: true, taxRatesOutput: true, taxRatesInput: true, documentLines: true, expenses: true,
            recurringExpenses: true, salaryComponents: true, employeeLoans: true,
          },
        },
      },
    });
    if (!a) throw new NotFoundError("Account");
    if (a.isSystem) throw new ConflictError("System accounts cannot be deleted.");
    if (a._count.journalLines > 0) throw new ConflictError("This account has postings. Make it inactive instead.");
    if (a._count.children > 0) throw new ConflictError("Move or delete its sub-accounts first.");
    const refs = Object.entries(a._count).filter(([k, n]) => k !== "journalLines" && k !== "children" && n > 0);
    if (refs.length > 0) {
      throw new ConflictError("Items, bank accounts, tax rates or documents use this account. Make it inactive instead.");
    }
    const { _count: _ignored, ...row } = a;
    await tx.ledgerAccount.delete({ where: { id } });
    await recordAudit(ctx, { action: "DELETE", entity: "LedgerAccount", entityId: id, before: row, summary: `Deleted account ${a.code} ${a.name}` }, tx);
    return { id };
  });
}

export const LEDGER_ROW_LIMIT = 2000;

/**
 * Account transactions with a running balance. The balance before `from` is
 * the opening row, so the running figure is right for any date window.
 */
export async function accountLedger(ctx: TenantContext, id: string, range: { from: Date; to: Date }) {
  const account = await db.ledgerAccount.findFirst({ where: { id, ...scope(ctx) }, select: { type: true } });
  if (!account) throw new NotFoundError("Account");

  const [opening, lines] = await Promise.all([
    db.journalLine.aggregate({
      where: { ...scope(ctx), ledgerAccountId: id, date: { lt: range.from } },
      _sum: { debit: true, credit: true },
    }),
    db.journalLine.findMany({
      where: { ...scope(ctx), ledgerAccountId: id, date: { gte: range.from, lte: range.to } },
      orderBy: [{ date: "asc" }, { journalEntry: { createdAt: "asc" } }, { lineNo: "asc" }],
      take: LEDGER_ROW_LIMIT + 1,
      include: {
        journalEntry: { select: { id: true, entryNo: true, source: true, sourceType: true, sourceId: true, memo: true } },
        party: { select: { id: true, name: true, type: true } },
      },
    }),
  ]);

  const openingBalance = naturalBalance(account.type, D(opening._sum.debit ?? 0), D(opening._sum.credit ?? 0));
  let running = openingBalance;
  const truncated = lines.length > LEDGER_ROW_LIMIT;
  const rows = lines.slice(0, LEDGER_ROW_LIMIT).map((l) => {
    running = running.plus(naturalBalance(account.type, D(l.debit), D(l.credit)));
    return { ...l, running };
  });
  return { openingBalance, rows, closingBalance: running, truncated };
}
