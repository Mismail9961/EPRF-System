import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, percentOf, toDbString, toMoney } from "@/lib/money";
import { dueRuns, nextRun } from "@/lib/recurrence";
import { decimalString, nullable, parseDate, parseOptionalDate } from "@/lib/validations/common";
import type { ExpenseInput, RecurringExpenseInput } from "@/lib/validations/expenses";
import { recordAudit } from "@/server/audit";
import { buildExpenseLines } from "@/server/posting/expense";
import { postJournal, reverseJournal, systemAccountId } from "@/server/services/ledger";
import { assertJobs, jobOptions } from "@/server/services/jobs/options";
import { nextNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

export const EXPENSE_SORTS = ["date", "number", "total"] as const;

export function expenseWhere(ctx: TenantContext, p: ListParams): Prisma.ExpenseWhereInput {
  const range = dateRange(p);
  return {
    ...scope(ctx),
    ...(p.status === "POSTED" || p.status === "VOID" ? { status: p.status } : {}),
    ...(range ? { date: range } : {}),
    ...(p.party ? { partyId: p.party } : {}),
    ...(p.extra.account ? { expenseAccountId: p.extra.account } : {}),
    ...(p.q
      ? {
          OR: [
            { number: { contains: p.q, mode: "insensitive" } },
            { reference: { contains: p.q, mode: "insensitive" } },
            { description: { contains: p.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

export async function listExpenses(ctx: TenantContext, p: ListParams<(typeof EXPENSE_SORTS)[number]>) {
  const where = expenseWhere(ctx, p);
  const orderBy: Prisma.ExpenseOrderByWithRelationInput[] =
    p.sort === "number" ? [{ number: p.dir }] : p.sort === "total" ? [{ total: p.dir }] : [{ date: p.dir }, { createdAt: p.dir }];
  const [rows, total, sums] = await Promise.all([
    db.expense.findMany({
      where,
      orderBy,
      ...paginate(p),
      include: { expenseAccount: { select: { code: true, name: true } }, bankAccount: { select: { name: true } }, party: { select: { name: true } } },
    }),
    db.expense.count({ where }),
    db.expense.aggregate({ where: { ...where, status: "POSTED" }, _sum: { total: true } }),
  ]);
  return { rows, total, sum: D(sums._sum.total ?? 0) };
}

export async function getExpense(ctx: TenantContext, id: string) {
  const expense = await db.expense.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      bankAccount: { select: { id: true, name: true } },
      expenseAccount: { select: { id: true, code: true, name: true } },
      taxRate: { select: { name: true, rate: true } },
      party: { select: { id: true, name: true } },
      job: { select: { id: true, code: true, name: true } },
      journalEntry: { select: { id: true, entryNo: true, reversedBy: { select: { id: true, entryNo: true } } } },
      recurring: { select: { id: true, name: true } },
    },
  });
  if (!expense) throw new NotFoundError("Expense");
  return expense;
}

/** Pickers for the expense and recurring-expense forms. */
export async function expenseFormOptions(ctx: TenantContext) {
  const [banks, accounts, taxRates, suppliers, jobs] = await Promise.all([
    db.bankAccount.findMany({ where: { ...scope(ctx), isActive: true, currency: ctx.baseCurrency }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true, kind: true, currency: true } }),
    db.ledgerAccount.findMany({ where: { ...scope(ctx), isActive: true, type: "EXPENSE" }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    db.taxRate.findMany({ where: { ...scope(ctx), isActive: true, kind: { not: "WITHHOLDING" } }, orderBy: { rate: "asc" }, select: { id: true, name: true, rate: true } }),
    db.party.findMany({ where: { ...scope(ctx), isActive: true, type: { in: ["SUPPLIER", "BOTH"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    jobOptions(ctx),
  ]);
  return {
    jobs,
    // Expenses post in base currency, so only base-currency accounts are offered.
    banks: banks.map((b) => ({ value: b.id, label: b.name, hint: b.kind === "CASH" ? "Cash" : undefined })),
    accounts: accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` })),
    taxRates: taxRates.map((t) => ({ value: t.id, label: t.name, rate: D(t.rate).toString() })),
    suppliers: suppliers.map((s) => ({ value: s.id, label: s.name, hint: s.code })),
  };
}

interface ExpenseData {
  date: Date;
  bankAccountId: string;
  expenseAccountId: string;
  amount: string;
  taxRateId: string | null;
  partyId: string | null;
  jobId: string | null;
  reference: string | null;
  description: string | null;
  receiptUrl: string | null;
  recurringExpenseId: string | null;
}

/** Create and post one expense inside the caller's transaction. */
async function postExpenseInTx(tx: Tx, ctx: TenantContext, data: ExpenseData) {
  await assertJobs(tx, ctx, [data.jobId]);
  const [bank, account, taxRate, party] = await Promise.all([
    tx.bankAccount.findFirst({ where: { id: data.bankAccountId, ...scope(ctx) }, select: { id: true, name: true, isActive: true, currency: true, ledgerAccountId: true } }),
    tx.ledgerAccount.findFirst({ where: { id: data.expenseAccountId, ...scope(ctx) }, select: { id: true, type: true, isActive: true } }),
    data.taxRateId ? tx.taxRate.findFirst({ where: { id: data.taxRateId, ...scope(ctx) }, select: { id: true, rate: true, kind: true, inputAccountId: true } }) : null,
    data.partyId ? tx.party.findFirst({ where: { id: data.partyId, ...scope(ctx) }, select: { id: true } }) : null,
  ]);
  if (!bank || !bank.isActive) throw new ValidationError("Choose an active bank or cash account.", { bankAccountId: ["Choose an active account."] });
  if (bank.currency !== ctx.baseCurrency) {
    throw new ValidationError(`${bank.name} is in ${bank.currency}. Expenses post in ${ctx.baseCurrency}; record foreign-currency spending as a bill and pay it.`, { bankAccountId: ["Choose an account in the base currency."] });
  }
  if (!account || !account.isActive || account.type !== "EXPENSE") throw new ValidationError("Choose an active expense account.", { expenseAccountId: ["Choose an expense account."] });
  if (data.taxRateId && (!taxRate || taxRate.kind === "WITHHOLDING")) throw new ValidationError("Choose a sales-tax rate.", { taxRateId: ["Choose a tax rate."] });
  if (data.partyId && !party) throw new NotFoundError("Supplier");

  const amount = toMoney(data.amount);
  const taxAmount = taxRate ? toMoney(percentOf(amount, taxRate.rate.toString())) : D(0);
  const total = amount.plus(taxAmount);
  const number = await nextNumber(tx, ctx.organizationId, "EXPENSE", data.date);
  const taxAccount = taxRate ? (taxRate.inputAccountId ?? (await systemAccountId(tx, ctx.organizationId, "INPUT_TAX"))) : null;

  const expense = await tx.expense.create({
    data: {
      ...scope(ctx),
      number,
      date: data.date,
      bankAccountId: bank.id,
      expenseAccountId: account.id,
      partyId: data.partyId,
      jobId: data.jobId,
      amount: toDbString(amount),
      taxRateId: taxRate?.id ?? null,
      taxAmount: toDbString(taxAmount),
      total: toDbString(total),
      reference: data.reference,
      description: data.description,
      receiptUrl: data.receiptUrl,
      recurringExpenseId: data.recurringExpenseId,
      status: "POSTED",
    },
  });
  const posted = await postJournal(tx, ctx, {
    date: data.date,
    source: "EXPENSE",
    sourceType: "Expense",
    sourceId: expense.id,
    memo: data.description ? `Expense ${number}: ${data.description}` : `Expense ${number}`,
    lines: buildExpenseLines({
      number,
      expenseAccountId: account.id,
      bankLedgerAccountId: bank.ledgerAccountId,
      amount,
      tax: taxRate && taxAccount ? { taxRateId: taxRate.id, accountId: taxAccount, amount: taxAmount } : null,
      partyId: data.partyId,
      description: data.description,
      jobId: data.jobId,
    }),
  });
  await tx.expense.update({ where: { id: expense.id }, data: { journalEntryId: posted.id } });
  await recordAudit(ctx, { action: "POST", entity: "Expense", entityId: expense.id, after: { number, total: total.toString() }, summary: `Posted expense ${number} for ${total.toFixed(2)}` }, tx);
  return { id: expense.id, number };
}

export async function createExpense(ctx: TenantContext, input: ExpenseInput) {
  return db.$transaction((tx) =>
    postExpenseInTx(tx, ctx, {
      date: parseDate(input.date),
      bankAccountId: input.bankAccountId,
      expenseAccountId: input.expenseAccountId,
      amount: decimalString(input.amount),
      taxRateId: nullable(input.taxRateId),
      partyId: nullable(input.partyId),
      jobId: nullable(input.jobId),
      reference: nullable(input.reference),
      description: nullable(input.description),
      receiptUrl: nullable(input.receiptUrl),
      recurringExpenseId: null,
    }),
  );
}

/** Void: reversing entry, status VOID (D10). */
export async function voidExpense(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const expense = await tx.expense.findFirst({ where: { id, ...scope(ctx) } });
    if (!expense) throw new NotFoundError("Expense");
    if (expense.status === "VOID") throw new ConflictError(`${expense.number} is already void.`);
    if (expense.journalEntryId) await reverseJournal(tx, ctx, expense.journalEntryId, { memo: `Void ${expense.number}: ${reason}` });
    await tx.expense.update({ where: { id }, data: { status: "VOID", voidedAt: new Date() } });
    await recordAudit(ctx, { action: "VOID", entity: "Expense", entityId: id, summary: `Voided expense ${expense.number}: ${reason}` }, tx);
    return { id };
  });
}

// ---------------------------------------------------------------------------
// Recurring expenses
// ---------------------------------------------------------------------------

export async function listRecurringExpenses(ctx: TenantContext) {
  return db.recurringExpense.findMany({
    where: scope(ctx),
    orderBy: [{ isActive: "desc" }, { nextRunDate: "asc" }],
    include: { expenseAccount: { select: { code: true, name: true } }, bankAccount: { select: { name: true } }, taxRate: { select: { name: true } }, _count: { select: { expenses: true } } },
  });
}

export async function saveRecurringExpense(ctx: TenantContext, input: RecurringExpenseInput) {
  return db.$transaction(async (tx) => {
    const clash = await tx.recurringExpense.findFirst({ where: { ...scope(ctx), name: input.name, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { id: true } });
    if (clash) throw new ValidationError(`A recurring expense called ${input.name} already exists.`, { name: ["Choose another name."] });
    const [bank, account] = await Promise.all([
      tx.bankAccount.findFirst({ where: { id: input.bankAccountId, ...scope(ctx), isActive: true }, select: { id: true } }),
      tx.ledgerAccount.findFirst({ where: { id: input.expenseAccountId, ...scope(ctx), isActive: true, type: "EXPENSE" }, select: { id: true } }),
    ]);
    if (!bank) throw new ValidationError("Choose an active bank or cash account.", { bankAccountId: ["Choose an active account."] });
    if (!account) throw new ValidationError("Choose an active expense account.", { expenseAccountId: ["Choose an expense account."] });

    const startDate = parseDate(input.startDate);
    const data = {
      name: input.name,
      frequency: input.frequency,
      startDate,
      endDate: parseOptionalDate(input.endDate),
      bankAccountId: bank.id,
      expenseAccountId: account.id,
      amount: toDbString(toMoney(decimalString(input.amount))),
      taxRateId: nullable(input.taxRateId),
      jobId: nullable(input.jobId),
      description: nullable(input.description),
    };
    await assertJobs(tx, ctx, [data.jobId]);
    if (!input.id) {
      const created = await tx.recurringExpense.create({ data: { ...scope(ctx), ...data, nextRunDate: startDate } });
      await recordAudit(ctx, { action: "CREATE", entity: "RecurringExpense", entityId: created.id, after: data, summary: `Created recurring expense ${input.name}` }, tx);
      return { id: created.id };
    }
    const existing = await tx.recurringExpense.findFirst({ where: { id: input.id, ...scope(ctx) } });
    if (!existing) throw new NotFoundError("Recurring expense");
    // A schedule that has not run yet restarts from its (new) start date.
    const nextRunDate = existing.lastRunAt ? existing.nextRunDate : startDate;
    await tx.recurringExpense.update({ where: { id: existing.id }, data: { ...data, nextRunDate } });
    await recordAudit(ctx, { action: "UPDATE", entity: "RecurringExpense", entityId: existing.id, before: existing, after: data, summary: `Updated recurring expense ${input.name}` }, tx);
    return { id: existing.id };
  });
}

export async function setRecurringActive(ctx: TenantContext, id: string, isActive: boolean) {
  const existing = await db.recurringExpense.findFirst({ where: { id, ...scope(ctx) }, select: { id: true, name: true } });
  if (!existing) throw new NotFoundError("Recurring expense");
  await db.recurringExpense.update({ where: { id }, data: { isActive } });
  await recordAudit(ctx, { action: "UPDATE", entity: "RecurringExpense", entityId: id, summary: `${isActive ? "Resumed" : "Paused"} recurring expense ${existing.name}` });
  return { id };
}

/** Delete a schedule that never posted; one with history is paused instead. */
export async function deleteRecurringExpense(ctx: TenantContext, id: string) {
  const existing = await db.recurringExpense.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { expenses: true } } } });
  if (!existing) throw new NotFoundError("Recurring expense");
  if (existing._count.expenses > 0) throw new ConflictError(`${existing.name} has posted ${existing._count.expenses} expense(s). Pause it instead, so its history stays linked.`);
  await db.recurringExpense.delete({ where: { id } });
  await recordAudit(ctx, { action: "DELETE", entity: "RecurringExpense", entityId: id, before: existing, summary: `Deleted recurring expense ${existing.name}` });
  return { id };
}

/**
 * Post every run that has fallen due up to `today`, for every active schedule.
 * Each schedule runs in its own transaction, so one failure (a locked period,
 * an inactive account) does not block the rest; failures are reported back.
 */
export async function runDueRecurringExpenses(ctx: TenantContext, today: Date) {
  const due = await db.recurringExpense.findMany({ where: { ...scope(ctx), isActive: true, nextRunDate: { lte: today } } });
  let posted = 0;
  const failed: { name: string; error: string }[] = [];
  for (const r of due) {
    const runs = dueRuns(r.nextRunDate, r.frequency, today, r.endDate, r.startDate.getUTCDate());
    try {
      await db.$transaction(async (tx) => {
        for (const date of runs) {
          await postExpenseInTx(tx, ctx, {
            date,
            bankAccountId: r.bankAccountId,
            expenseAccountId: r.expenseAccountId,
            amount: r.amount.toString(),
            taxRateId: r.taxRateId,
            partyId: null,
            jobId: r.jobId,
            reference: r.name,
            description: r.description ?? r.name,
            receiptUrl: null,
            recurringExpenseId: r.id,
          });
        }
        const last = runs.at(-1);
        const next = last ? nextRun(last, r.frequency, r.startDate.getUTCDate()) : r.nextRunDate;
        const finished = r.endDate !== null && next > r.endDate;
        await tx.recurringExpense.update({ where: { id: r.id }, data: { nextRunDate: next, lastRunAt: new Date(), ...(finished ? { isActive: false } : {}) } });
      });
      posted += runs.length;
    } catch (e) {
      failed.push({ name: r.name, error: e instanceof Error ? e.message : "Could not post." });
    }
  }
  return { posted, failed };
}
