import "server-only";

import type { AccountType, DocumentType, Prisma } from "@/generated/prisma/client";
import { AGING_BUCKETS, type AgingBucket, ageItems, daysOverdue } from "@/lib/aging";
import { type MonthWindow, fiscalYearStart, sumByMonth, trailingMonths } from "@/lib/dashboard";
import { db } from "@/lib/db";
import { D, type Decimal, sum } from "@/lib/money";
import { ledgerTotals, naturalBalance } from "@/server/services/accounts";
import { openAmount } from "@/server/services/documents/links";
import { type TenantContext, scope } from "@/server/tenant";

/**
 * Dashboard figures. Balances and P&L read the ledger (invariant 4); only the
 * aging split reads open documents, and any difference to the ledger balance is
 * shown as its own line rather than hidden.
 */

export interface DashboardSections {
  cash: boolean;
  receivables: boolean;
  payables: boolean;
  profit: boolean;
}

export interface AgingSummary {
  total: Decimal;
  buckets: { label: AgingBucket; amount: Decimal }[];
  /** Ledger balance not carried by an open document: opening balances, unapplied payments. */
  unallocated: Decimal;
  overdueCount: number;
  overdueAmount: Decimal;
  openCount: number;
}

export interface DashboardData {
  fiscalYearFrom: Date;
  asAt: Date;
  cash: { total: Decimal; accounts: { id: string; name: string; balance: Decimal }[] } | null;
  profit: {
    income: Decimal;
    expense: Decimal;
    net: Decimal;
    months: (MonthWindow & { income: Decimal; expense: Decimal })[];
  } | null;
  receivables: (AgingSummary & { top: { id: string; name: string; balance: Decimal }[] }) | null;
  payables: AgingSummary | null;
}

type AccountRef = { id: string; name: string; type: AccountType; subType: string; systemKey: string | null };

const RECEIVABLE_TYPES: DocumentType[] = ["INVOICE", "ADVANCE_INVOICE", "ARREARS_INVOICE"];
const PAYABLE_TYPES: DocumentType[] = ["BILL", "ADVANCE_BILL", "ARREARS_BILL"];

/** Natural-side balance of a set of accounts, from ledger totals. */
function balanceOf(accounts: readonly AccountRef[], totals: Awaited<ReturnType<typeof ledgerTotals>>): Decimal {
  return sum(
    accounts.map((a) => {
      const t = totals.get(a.id);
      return t ? naturalBalance(a.type, t.debit, t.credit) : D(0);
    }),
  );
}

async function cashSection(ctx: TenantContext, accounts: AccountRef[], asAt: Date) {
  const cash = accounts.filter((a) => a.subType === "BANK" || a.subType === "CASH");
  if (cash.length === 0) return { total: D(0), accounts: [] };
  const totals = await ledgerTotals(ctx, { ledgerAccountId: { in: cash.map((a) => a.id) }, date: { lte: asAt } });
  const rows = cash
    .map((a) => ({ id: a.id, name: a.name, balance: balanceOf([a], totals) }))
    .sort((x, y) => y.balance.comparedTo(x.balance));
  return { total: sum(rows.map((r) => r.balance)), accounts: rows };
}

async function profitSection(ctx: TenantContext, accounts: AccountRef[], fyFrom: Date, asAt: Date) {
  const income = accounts.filter((a) => a.type === "INCOME");
  const expense = accounts.filter((a) => a.type === "EXPENSE");
  const months = trailingMonths(asAt, 12);
  const firstMonth = months[0]?.from ?? asAt;

  const daily = (ids: string[]) =>
    ids.length === 0
      ? Promise.resolve([])
      : db.journalLine.groupBy({
          by: ["date"],
          where: { ...scope(ctx), ledgerAccountId: { in: ids }, date: { gte: firstMonth, lte: asAt } },
          _sum: { debit: true, credit: true },
        });

  const [ytd, incomeDaily, expenseDaily] = await Promise.all([
    ledgerTotals(ctx, { ledgerAccountId: { in: [...income, ...expense].map((a) => a.id) }, date: { gte: fyFrom, lte: asAt } }),
    daily(income.map((a) => a.id)),
    daily(expense.map((a) => a.id)),
  ]);

  const incomeByMonth = sumByMonth(
    incomeDaily.map((g) => ({ date: g.date, amount: D(g._sum.credit ?? 0).minus(D(g._sum.debit ?? 0)) })),
    months,
  );
  const expenseByMonth = sumByMonth(
    expenseDaily.map((g) => ({ date: g.date, amount: D(g._sum.debit ?? 0).minus(D(g._sum.credit ?? 0)) })),
    months,
  );

  const incomeTotal = balanceOf(income, ytd);
  const expenseTotal = balanceOf(expense, ytd);
  return {
    income: incomeTotal,
    expense: expenseTotal,
    net: incomeTotal.minus(expenseTotal),
    months: months.map((m) => ({
      ...m,
      income: incomeByMonth.get(m.key) ?? D(0),
      expense: expenseByMonth.get(m.key) ?? D(0),
    })),
  };
}

async function agingSection(
  ctx: TenantContext,
  account: AccountRef | undefined,
  types: DocumentType[],
  asAt: Date,
): Promise<AgingSummary> {
  const where: Prisma.DocumentWhereInput = {
    ...scope(ctx),
    type: { in: types },
    status: { in: ["APPROVED", "SENT", "PARTIAL"] },
    date: { lte: asAt },
  };
  const [docs, totals] = await Promise.all([
    db.document.findMany({ where, select: { dueDate: true, total: true, amountPaid: true, amountCredited: true, exchangeRate: true } }),
    account ? ledgerTotals(ctx, { ledgerAccountId: account.id, date: { lte: asAt } }) : Promise.resolve(new Map()),
  ]);

  // Documents carry their own currency; the ledger is in base currency.
  const open = docs
    .map((d) => ({ dueDate: d.dueDate, open: openAmount(d).times(D(d.exchangeRate)) }))
    .filter((d) => d.open.greaterThan(0));
  const aged = ageItems(open, asAt);
  const overdue = open.filter((d) => daysOverdue(d.dueDate, asAt) > 0);
  const total = account ? balanceOf([account], totals) : D(0);
  const onDocuments = sum(open.map((d) => d.open));

  return {
    total,
    buckets: AGING_BUCKETS.map((label) => ({ label, amount: aged[label] })),
    unallocated: total.minus(onDocuments),
    overdueCount: overdue.length,
    overdueAmount: sum(overdue.map((d) => d.open)),
    openCount: open.length,
  };
}

async function topDebtors(ctx: TenantContext, account: AccountRef | undefined, asAt: Date, limit = 5) {
  if (!account) return [];
  const groups = await db.journalLine.groupBy({
    by: ["partyId"],
    where: { ...scope(ctx), ledgerAccountId: account.id, partyId: { not: null }, date: { lte: asAt } },
    _sum: { debit: true, credit: true },
  });
  const ranked = groups
    .map((g) => ({ id: g.partyId as string, balance: D(g._sum.debit ?? 0).minus(D(g._sum.credit ?? 0)) }))
    .filter((g) => g.balance.greaterThan(0))
    .sort((a, b) => b.balance.comparedTo(a.balance))
    .slice(0, limit);
  if (ranked.length === 0) return [];
  const parties = await db.party.findMany({
    where: { ...scope(ctx), id: { in: ranked.map((r) => r.id) } },
    select: { id: true, name: true },
  });
  const names = new Map(parties.map((p) => [p.id, p.name]));
  return ranked.map((r) => ({ ...r, name: names.get(r.id) ?? "Unknown customer" }));
}

export async function dashboardData(
  ctx: TenantContext,
  asAt: Date,
  sections: DashboardSections,
): Promise<DashboardData> {
  const [org, accounts] = await Promise.all([
    db.organization.findFirst({ where: { id: ctx.organizationId }, select: { fiscalYearStartMonth: true } }),
    db.ledgerAccount.findMany({
      where: scope(ctx),
      select: { id: true, name: true, type: true, subType: true, systemKey: true },
    }),
  ]);
  const fyFrom = fiscalYearStart(org?.fiscalYearStartMonth ?? 1, asAt);
  const ar = accounts.find((a) => a.systemKey === "ACCOUNTS_RECEIVABLE");
  const ap = accounts.find((a) => a.systemKey === "ACCOUNTS_PAYABLE");

  const [cash, profit, receivables, top, payables] = await Promise.all([
    sections.cash ? cashSection(ctx, accounts, asAt) : null,
    sections.profit ? profitSection(ctx, accounts, fyFrom, asAt) : null,
    sections.receivables ? agingSection(ctx, ar, RECEIVABLE_TYPES, asAt) : null,
    sections.receivables ? topDebtors(ctx, ar, asAt) : [],
    sections.payables ? agingSection(ctx, ap, PAYABLE_TYPES, asAt) : null,
  ]);

  return {
    fiscalYearFrom: fyFrom,
    asAt,
    cash,
    profit,
    receivables: receivables ? { ...receivables, top } : null,
    payables,
  };
}
