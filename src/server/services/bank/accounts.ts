import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { D, type Decimal } from "@/lib/money";
import type { BankAccountInput } from "@/lib/validations/bank";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { buildBankOpeningLines } from "@/server/posting/bank";
import { ledgerTotals } from "@/server/services/accounts";
import { postJournal, systemAccountId } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

/** Ledger balance of each bank account (assets: debit − credit), as at a date. */
export async function bankBalances(ctx: TenantContext, ledgerAccountIds: string[], asAt?: Date): Promise<Map<string, Decimal>> {
  if (ledgerAccountIds.length === 0) return new Map();
  const totals = await ledgerTotals(ctx, { ledgerAccountId: { in: ledgerAccountIds }, ...(asAt ? { date: { lte: asAt } } : {}) });
  return new Map(ledgerAccountIds.map((id) => {
    const t = totals.get(id);
    return [id, t ? t.debit.minus(t.credit) : D(0)];
  }));
}

export async function listBankAccounts(ctx: TenantContext, opts: { includeInactive?: boolean } = {}) {
  const rows = await db.bankAccount.findMany({
    where: { ...scope(ctx), ...(opts.includeInactive ? {} : { isActive: true }) },
    orderBy: [{ isActive: "desc" }, { isDefault: "desc" }, { name: "asc" }],
    include: { ledgerAccount: { select: { id: true, code: true, name: true } } },
  });
  const [balances, uncleared] = await Promise.all([
    bankBalances(ctx, rows.map((r) => r.ledgerAccountId)),
    db.bankTransaction.groupBy({ by: ["bankAccountId"], where: { ...scope(ctx), clearedDate: null }, _count: { _all: true } }),
  ]);
  const unclearedMap = new Map(uncleared.map((u) => [u.bankAccountId, u._count._all]));
  return rows.map((r) => ({ ...r, balance: balances.get(r.ledgerAccountId) ?? D(0), uncleared: unclearedMap.get(r.id) ?? 0 }));
}

export async function getBankAccount(ctx: TenantContext, id: string) {
  const account = await db.bankAccount.findFirst({ where: { id, ...scope(ctx) }, include: { ledgerAccount: { select: { id: true, code: true, name: true } } } });
  if (!account) throw new NotFoundError("Bank account");
  const balances = await bankBalances(ctx, [account.ledgerAccountId]);
  return { ...account, balance: balances.get(account.ledgerAccountId) ?? D(0) };
}

/** Picker rows for payment, transfer and reconciliation forms. */
export async function bankAccountOptions(ctx: TenantContext) {
  const rows = await db.bankAccount.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true, kind: true, currency: true } });
  return rows.map((r) => ({ value: r.id, label: r.name, hint: r.currency === ctx.baseCurrency ? (r.kind === "CASH" ? "Cash" : undefined) : r.currency, currency: r.currency }));
}

/** The next free code under a parent, e.g. 1111, 1112 under 1110. */
async function nextChildCode(tx: Tx, organizationId: string, parentCode: string): Promise<string> {
  const taken = new Set((await tx.ledgerAccount.findMany({ where: { organizationId }, select: { code: true } })).map((a) => a.code));
  const start = Number(parentCode);
  if (Number.isFinite(start)) {
    for (let n = start + 1; n < start + 1000; n++) if (!taken.has(String(n))) return String(n);
  }
  for (let n = 1; ; n++) if (!taken.has(`${parentCode}-${n}`)) return `${parentCode}-${n}`;
}

/** Create a bank/cash account with its own ledger account, or edit its details. */
export async function saveBankAccount(ctx: TenantContext, input: BankAccountInput) {
  return db.$transaction(async (tx) => {
    const clash = await tx.bankAccount.findFirst({ where: { ...scope(ctx), name: input.name, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { id: true } });
    if (clash) throw new ValidationError(`An account called ${input.name} already exists.`, { name: ["Choose another name."] });
    const details = {
      name: input.name,
      bankName: nullable(input.bankName),
      accountNumber: nullable(input.accountNumber),
      iban: nullable(input.iban),
      branch: nullable(input.branch),
      isDefault: input.isDefault,
    };
    if (input.isDefault) await tx.bankAccount.updateMany({ where: { ...scope(ctx), isDefault: true }, data: { isDefault: false } });

    if (input.id) {
      const existing = await tx.bankAccount.findFirst({ where: { id: input.id, ...scope(ctx) } });
      if (!existing) throw new NotFoundError("Bank account");
      if (existing.currency !== input.currency) {
        const used = await tx.journalLine.count({ where: { ...scope(ctx), ledgerAccountId: existing.ledgerAccountId } });
        if (used > 0) throw new ConflictError(`${existing.name} already has postings, so its currency cannot change.`);
      }
      await tx.bankAccount.update({ where: { id: existing.id }, data: { ...details, currency: input.currency } });
      await tx.ledgerAccount.update({ where: { id: existing.ledgerAccountId }, data: { name: input.name } });
      await recordAudit(ctx, { action: "UPDATE", entity: "BankAccount", entityId: existing.id, before: existing, after: details, summary: `Updated bank account ${input.name}` }, tx);
      return { id: existing.id };
    }

    const parentCode = input.kind === "BANK" ? "1110" : "1010";
    const parent = await tx.ledgerAccount.findFirst({ where: { ...scope(ctx), code: parentCode }, select: { id: true } });
    const code = await nextChildCode(tx, ctx.organizationId, input.kind === "BANK" ? "1110" : "1100");
    const ledger = await tx.ledgerAccount.create({
      data: { ...scope(ctx), code, name: input.name, type: "ASSET", subType: input.kind, parentId: parent?.id ?? null, currency: input.currency === ctx.baseCurrency ? null : input.currency, description: `Ledger account for ${input.kind === "BANK" ? "bank" : "cash"} account ${input.name}` },
    });
    const opening = D(decimalString(input.openingBalance));
    if (!opening.isZero() && !input.openingDate) throw new ValidationError("Enter the date of the opening balance.", { openingDate: ["Required with an opening balance."] });
    if (!opening.isZero() && input.currency !== ctx.baseCurrency) throw new ValidationError(`Enter the opening balance of a ${input.currency} account as a journal in ${ctx.baseCurrency}.`, { openingBalance: ["Only for base-currency accounts."] });
    const account = await tx.bankAccount.create({
      data: { ...scope(ctx), ...details, kind: input.kind, currency: input.currency, ledgerAccountId: ledger.id, openingBalance: opening.toFixed(4), openingDate: input.openingDate ? parseDate(input.openingDate) : null },
    });
    if (!opening.isZero() && input.openingDate) {
      const equity = await systemAccountId(tx, ctx.organizationId, "OPENING_BALANCE_EQUITY");
      await postJournal(tx, ctx, {
        date: parseDate(input.openingDate),
        source: "OPENING_BALANCE",
        sourceType: "BankAccount",
        sourceId: account.id,
        memo: `Opening balance: ${input.name}`,
        lines: buildBankOpeningLines({ bankLedgerAccountId: ledger.id, equityAccountId: equity, amount: opening, memo: `Opening balance: ${input.name}` }),
      });
    }
    await recordAudit(ctx, { action: "CREATE", entity: "BankAccount", entityId: account.id, after: { ...details, code, opening: opening.toString() }, summary: `Created ${input.kind === "BANK" ? "bank" : "cash"} account ${input.name} (${code})` }, tx);
    return { id: account.id };
  });
}

export async function setBankAccountActive(ctx: TenantContext, id: string, isActive: boolean) {
  const account = await db.bankAccount.findFirst({ where: { id, ...scope(ctx) } });
  if (!account) throw new NotFoundError("Bank account");
  if (!isActive) {
    const [balance] = [(await bankBalances(ctx, [account.ledgerAccountId])).get(account.ledgerAccountId) ?? D(0)];
    if (!balance.isZero()) throw new ConflictError(`${account.name} still holds a balance. Transfer it out before deactivating.`);
    if (account.isDefault) throw new ConflictError("Make another account the default first.");
  }
  await db.$transaction(async (tx) => {
    await tx.bankAccount.update({ where: { id }, data: { isActive } });
    await tx.ledgerAccount.update({ where: { id: account.ledgerAccountId }, data: { isActive } });
    await recordAudit(ctx, { action: "UPDATE", entity: "BankAccount", entityId: id, summary: `${isActive ? "Reactivated" : "Deactivated"} ${account.name}` }, tx);
  });
  return { id };
}
