import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, dateRange, paginate } from "@/lib/list-params";
import { D, toDbString } from "@/lib/money";
import type { LoanInput, PaySlipsInput } from "@/lib/validations/payroll";
import { nullable, parseDate } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { buildLoanDisbursementLines, buildSalaryPaymentLines } from "@/server/posting/payroll";
import { type Tx, postJournal, reverseJournal } from "@/server/services/ledger";
import { nextNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

import { fullName } from "./employees";
import { syncPeriodStatus } from "./periods";
import { payrollAccounts } from "./setup";

export const PAID_SORTS = ["paidAt", "net", "employee"] as const;

/** Posted payslips still to be paid. */
export async function payableSlips(ctx: TenantContext) {
  return db.payslip.findMany({
    where: { ...scope(ctx), status: "POSTED", run: { status: "POSTED" } },
    orderBy: [{ run: { period: { startDate: "asc" } } }, { employee: { code: "asc" } }],
    include: {
      employee: { select: { id: true, code: true, firstName: true, lastName: true, bankName: true, bankAccountNumber: true, iban: true } },
      run: { select: { id: true, period: { select: { name: true, payDate: true } } } },
    },
  });
}

export async function listPaidSlips(ctx: TenantContext, p: ListParams<(typeof PAID_SORTS)[number]>) {
  const range = dateRange(p);
  const where: Prisma.PayslipWhereInput = {
    ...scope(ctx),
    status: "PAID",
    ...(range ? { paidAt: range } : {}),
    ...(p.extra.bank ? { bankAccountId: p.extra.bank } : {}),
    ...(p.q ? { OR: [{ employee: { firstName: { contains: p.q, mode: "insensitive" } } }, { employee: { lastName: { contains: p.q, mode: "insensitive" } } }, { employee: { code: { contains: p.q, mode: "insensitive" } } }, { paymentReference: { contains: p.q, mode: "insensitive" } }] } : {}),
  };
  const orderBy: Prisma.PayslipOrderByWithRelationInput[] = p.sort === "net" ? [{ netPay: p.dir }] : p.sort === "employee" ? [{ employee: { firstName: p.dir } }] : [{ paidAt: p.dir }, { createdAt: "desc" }];
  const [rows, total] = await Promise.all([
    db.payslip.findMany({ where, orderBy, ...paginate(p), include: { employee: { select: { code: true, firstName: true, lastName: true } }, run: { select: { period: { select: { name: true } } } }, bankAccount: { select: { name: true } } } }),
    db.payslip.count({ where }),
  ]);
  return { rows, total };
}

export async function getPayslip(ctx: TenantContext, id: string) {
  const slip = await db.payslip.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      employee: { include: { department: { select: { name: true } }, designation: { select: { name: true } } } },
      run: { select: { id: true, status: true, period: true } },
      lines: { orderBy: { sortOrder: "asc" } },
      bankAccount: { select: { id: true, name: true } },
    },
  });
  if (!slip) throw new NotFoundError("Payslip");
  const payment = slip.status === "PAID" ? await db.journalEntry.findFirst({ where: { ...scope(ctx), sourceType: "SalaryPayment", sourceId: id, isReversal: false, reversedBy: { is: null } }, orderBy: { createdAt: "desc" }, select: { id: true, entryNo: true } }) : null;
  return { ...slip, payment };
}

async function baseBank(tx: Tx, ctx: TenantContext, id: string) {
  const bank = await tx.bankAccount.findFirst({ where: { id, ...scope(ctx), isActive: true } });
  if (!bank) throw new NotFoundError("Bank account");
  if (bank.currency !== ctx.baseCurrency) throw new ValidationError(`Pay salaries from a ${ctx.baseCurrency} account.`, { bankAccountId: [`Choose a ${ctx.baseCurrency} account.`] });
  return bank;
}

/** Pay posted payslips from one account: a journal each (Dr Salaries Payable / Cr Bank), so each shows on the statement. */
export async function paySlips(ctx: TenantContext, input: PaySlipsInput) {
  const ids = [...new Set(input.payslipIds)];
  const date = parseDate(input.date);
  return db.$transaction(
    async (tx) => {
      const bank = await baseBank(tx, ctx, input.bankAccountId);
      const { accounts } = await payrollAccounts(ctx, tx);
      await tx.$queryRaw`SELECT "id" FROM "payslip" WHERE "id" IN (${Prisma.join(ids)}) AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
      const slips = await tx.payslip.findMany({ where: { id: { in: ids }, ...scope(ctx) }, include: { employee: { select: { firstName: true, lastName: true } }, run: { select: { id: true, status: true, periodId: true, period: { select: { name: true, startDate: true } } } } } });
      if (slips.length !== ids.length) throw new NotFoundError("Payslip");
      const bad = slips.find((s) => s.status !== "POSTED" || s.run.status !== "POSTED");
      if (bad) throw new ConflictError(`${fullName(bad.employee)}'s payslip for ${bad.run.period.name} is not waiting to be paid.`);
      const early = slips.find((s) => date < s.run.period.startDate);
      if (early) throw new ValidationError(`The payment date is before ${early.run.period.name} starts.`, { date: ["Before the period starts."] });

      let total = D(0);
      for (const s of slips) {
        const memo = `Salary ${s.run.period.name}: ${fullName(s.employee)}`;
        if (D(s.netPay).greaterThan(0)) {
          await postJournal(tx, ctx, { date, source: "PAYROLL_PAYMENT", sourceType: "SalaryPayment", sourceId: s.id, memo, lines: buildSalaryPaymentLines({ employeeId: s.employeeId, amount: s.netPay.toString(), payable: accounts.payable, bank: bank.ledgerAccountId, memo }) });
          total = total.plus(s.netPay);
        }
        await tx.payslip.update({ where: { id: s.id }, data: { status: "PAID", paidAt: date, bankAccountId: bank.id, paymentReference: nullable(input.reference) } });
      }
      for (const runId of new Set(slips.map((s) => s.run.id))) {
        const left = await tx.payslip.count({ where: { runId, status: { not: "PAID" } } });
        if (!left) await tx.payrollRun.update({ where: { id: runId }, data: { status: "PAID" } });
        await syncPeriodStatus(tx, slips.find((s) => s.run.id === runId)!.run.periodId);
      }
      await recordAudit(ctx, { action: "POST", entity: "SalaryPayment", entityId: bank.id, after: { payslips: ids, total: total.toString(), date: input.date }, summary: `Paid ${slips.length} salar${slips.length === 1 ? "y" : "ies"} (${total.toFixed(2)}) from ${bank.name}` }, tx);
      return { count: slips.length, total: total.toString() };
    },
    { timeout: 60_000 },
  );
}

export async function voidSalaryPayment(ctx: TenantContext, payslipId: string, reason: string) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "payslip" WHERE "id" = ${payslipId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
    const slip = await tx.payslip.findFirst({ where: { id: payslipId, ...scope(ctx) }, include: { employee: { select: { firstName: true, lastName: true } }, run: { select: { id: true, periodId: true, period: { select: { name: true } } } } } });
    if (!slip) throw new NotFoundError("Payslip");
    if (slip.status !== "PAID") throw new ConflictError("This salary is not paid.");
    const entry = await tx.journalEntry.findFirst({ where: { ...scope(ctx), sourceType: "SalaryPayment", sourceId: payslipId, isReversal: false, reversedBy: { is: null } }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (entry) await reverseJournal(tx, ctx, entry.id, { memo: `Void salary payment: ${reason}` });
    await tx.payslip.update({ where: { id: payslipId }, data: { status: "POSTED", paidAt: null, bankAccountId: null, paymentReference: null } });
    await tx.payrollRun.updateMany({ where: { id: slip.run.id, status: "PAID" }, data: { status: "POSTED" } });
    await syncPeriodStatus(tx, slip.run.periodId);
    await recordAudit(ctx, { action: "VOID", entity: "SalaryPayment", entityId: payslipId, summary: `Voided the ${slip.run.period.name} salary payment to ${fullName(slip.employee)}: ${reason}` }, tx);
    return { id: payslipId };
  });
}

/** Lend to an employee: the money leaves the bank now and comes back through payroll. */
export async function createLoan(ctx: TenantContext, input: LoanInput) {
  return db.$transaction(async (tx) => {
    const employee = await tx.employee.findFirst({ where: { id: input.employeeId, ...scope(ctx), status: "ACTIVE" }, select: { id: true, firstName: true, lastName: true } });
    if (!employee) throw new NotFoundError("Active employee");
    const bank = await baseBank(tx, ctx, input.bankAccountId);
    const { accounts } = await payrollAccounts(ctx, tx);
    const date = parseDate(input.startDate);
    const number = await nextNumber(tx, ctx.organizationId, "LOAN", date);
    const principal = toDbString(D(input.principal));
    const loan = await tx.employeeLoan.create({
      data: { organizationId: ctx.organizationId, employeeId: employee.id, number, principal, installmentAmount: toDbString(D(input.installmentAmount)), startDate: date, balance: principal, ledgerAccountId: accounts.loan, note: nullable(input.note) },
    });
    const memo = `${number}: loan to ${fullName(employee)}`;
    const posted = await postJournal(tx, ctx, { date, source: "PAYROLL_PAYMENT", sourceType: "EmployeeLoan", sourceId: loan.id, memo, lines: buildLoanDisbursementLines({ employeeId: employee.id, amount: principal, loanAccount: accounts.loan, bank: bank.ledgerAccountId, memo }) });
    await recordAudit(ctx, { action: "CREATE", entity: "EmployeeLoan", entityId: loan.id, after: { number, principal, installment: input.installmentAmount, journal: posted.entryNo }, summary: `Lent ${principal} to ${fullName(employee)} (${number})` }, tx);
    return { id: loan.id, number };
  });
}

/** Cancel a loan nothing has been recovered on: the disbursement is reversed. */
export async function cancelLoan(ctx: TenantContext, id: string, reason: string) {
  return db.$transaction(async (tx) => {
    const loan = await tx.employeeLoan.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { installments: true, payslipLines: true } } } });
    if (!loan) throw new NotFoundError("Loan");
    if (loan.status !== "ACTIVE") throw new ConflictError("Only an active loan can be cancelled.");
    if (loan._count.installments) throw new ConflictError("Payroll has already recovered part of this loan, so it can't be cancelled.");
    if (loan._count.payslipLines) throw new ConflictError("A payroll run in progress deducts this loan. Recalculate or discard that run first.");
    const entry = await tx.journalEntry.findFirst({ where: { ...scope(ctx), sourceType: "EmployeeLoan", sourceId: id, isReversal: false, reversedBy: { is: null } }, select: { id: true } });
    if (entry) await reverseJournal(tx, ctx, entry.id, { memo: `Cancel loan ${loan.number}: ${reason}` });
    await tx.employeeLoan.update({ where: { id }, data: { status: "CANCELLED", balance: "0", note: [loan.note, `Cancelled: ${reason}`].filter(Boolean).join("\n") } });
    await recordAudit(ctx, { action: "VOID", entity: "EmployeeLoan", entityId: id, summary: `Cancelled loan ${loan.number}: ${reason}` }, tx);
    return { id };
  });
}

export async function loanEmployee(ctx: TenantContext, id: string) {
  const loan = await db.employeeLoan.findFirst({ where: { id, ...scope(ctx) }, select: { employeeId: true } });
  return loan?.employeeId ?? null;
}
