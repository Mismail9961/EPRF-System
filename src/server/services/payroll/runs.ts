import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, paginate } from "@/lib/list-params";
import { D, toDbString } from "@/lib/money";
import type { LineRole } from "@/lib/payroll";
import { FREQUENCY_LABELS, type OneOffInput, type PayslipJobInput } from "@/lib/validations/payroll";
import { decimalString, nullable } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { buildPayrollLines } from "@/server/posting/payroll";
import { assertJobs } from "@/server/services/jobs/options";
import { type Tx, postJournal, reverseJournal } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

import { calculateSlips, refreshRunTotals, writeSlips } from "./calc";
import { syncPeriodStatus } from "./periods";
import { payrollAccounts } from "./setup";

export const RUN_SORTS = ["period", "net", "created"] as const;

export function runWhere(ctx: TenantContext, p: ListParams): Prisma.PayrollRunWhereInput {
  const statuses = ["DRAFT", "APPROVED", "POSTED", "PAID", "VOID"] as const;
  return {
    ...scope(ctx),
    ...(statuses.includes(p.status as (typeof statuses)[number]) ? { status: p.status as (typeof statuses)[number] } : {}),
    ...(p.q ? { period: { name: { contains: p.q, mode: "insensitive" } } } : {}),
  };
}

export async function listRuns(ctx: TenantContext, p: ListParams<(typeof RUN_SORTS)[number]>) {
  const where = runWhere(ctx, p);
  const orderBy: Prisma.PayrollRunOrderByWithRelationInput[] = p.sort === "net" ? [{ totalNet: p.dir }] : p.sort === "created" ? [{ createdAt: p.dir }] : [{ period: { startDate: p.dir } }, { createdAt: "desc" }];
  const [rows, total] = await Promise.all([
    db.payrollRun.findMany({ where, orderBy, ...paginate(p), include: { period: { select: { name: true, startDate: true, endDate: true, payDate: true } } } }),
    db.payrollRun.count({ where }),
  ]);
  return { rows, total };
}

export async function getRun(ctx: TenantContext, id: string) {
  const run = await db.payrollRun.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      period: true,
      approvedBy: { select: { name: true } },
      journalEntry: { select: { id: true, entryNo: true, reversedBy: { select: { id: true, entryNo: true } } } },
      payslips: {
        orderBy: { employee: { code: "asc" } },
        include: {
          employee: { select: { id: true, code: true, firstName: true, lastName: true, department: { select: { name: true } } } },
          job: { select: { id: true, code: true, name: true } },
          lines: { orderBy: { sortOrder: "asc" } },
        },
      },
    },
  });
  if (!run) throw new NotFoundError("Payroll run");
  const oneOffs = await db.employeeSalaryComponent.findMany({
    where: { isRecurring: false, employeeId: { in: run.payslips.map((p) => p.employeeId) }, effectiveFrom: { lte: run.period.endDate }, effectiveTo: { gte: run.period.startDate } },
    orderBy: { createdAt: "asc" },
    include: { component: { select: { name: true, kind: true } }, employee: { select: { code: true, firstName: true, lastName: true } } },
  });
  return { ...run, oneOffs };
}

async function lockRun(tx: Tx, ctx: TenantContext, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "payroll_run" WHERE "id" = ${id} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  const run = await tx.payrollRun.findFirst({ where: { id, ...scope(ctx) }, include: { period: true } });
  if (!run) throw new NotFoundError("Payroll run");
  return run;
}

const mustBe = (run: { status: string }, ...allowed: string[]) => {
  if (!allowed.includes(run.status)) throw new ConflictError(`This run is ${run.status.toLowerCase()}; that can't be done now.`);
};

export async function generateRun(ctx: TenantContext, periodId: string) {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payroll_period" WHERE "id" = ${periodId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
      const period = await tx.payrollPeriod.findFirst({ where: { id: periodId, ...scope(ctx) }, include: { runs: { where: { status: { not: "VOID" } }, select: { id: true } } } });
      if (!period) throw new NotFoundError("Payroll period");
      if (period.status === "CLOSED") throw new ConflictError("This period is closed.");
      if (period.runs.length) throw new ConflictError("This period already has a payroll run.");
      const slips = await calculateSlips(tx, ctx, period);
      if (!slips.length) {
        const { settings } = await payrollAccounts(ctx, tx);
        throw new ValidationError(`No employees are paid ${FREQUENCY_LABELS[settings.payFrequency].toLowerCase()} in ${period.name}.`);
      }
      const run = await tx.payrollRun.create({ data: { organizationId: ctx.organizationId, periodId } });
      await writeSlips(tx, ctx, run.id, slips);
      await refreshRunTotals(tx, run.id);
      await syncPeriodStatus(tx, periodId);
      await recordAudit(ctx, { action: "CREATE", entity: "PayrollRun", entityId: run.id, after: { period: period.name, employees: slips.length }, summary: `Generated payroll for ${period.name} (${slips.length} employees)` }, tx);
      return { id: run.id };
    },
    { timeout: 60_000 },
  );
}

/** Recalculate a draft, for everyone or one employee, after attendance or pay has changed. */
export async function recalculateRun(ctx: TenantContext, runId: string, employeeId?: string) {
  return db.$transaction(
    async (tx) => {
      const run = await lockRun(tx, ctx, runId);
      mustBe(run, "DRAFT");
      // Re-run the whole roster so that new joiners appear and leavers drop out.
      const ids = employeeId ? [employeeId] : undefined;
      const jobs = new Map((await tx.payslip.findMany({ where: { runId }, select: { employeeId: true, jobId: true } })).map((s) => [s.employeeId, s.jobId]));
      await tx.payslip.deleteMany({ where: { runId, ...(ids ? { employeeId: { in: ids } } : {}) } });
      const slips = await calculateSlips(tx, ctx, run.period, ids);
      await writeSlips(tx, ctx, runId, slips, jobs);
      await refreshRunTotals(tx, runId);
      await recordAudit(ctx, { action: "UPDATE", entity: "PayrollRun", entityId: runId, summary: `Recalculated payroll for ${run.period.name}${employeeId ? " (one employee)" : ""}` }, tx);
      return { id: runId };
    },
    { timeout: 60_000 },
  );
}

export async function removeFromRun(ctx: TenantContext, runId: string, payslipId: string) {
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, runId);
    mustBe(run, "DRAFT");
    const slip = await tx.payslip.findFirst({ where: { id: payslipId, runId }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!slip) throw new NotFoundError("Payslip");
    await tx.payslip.delete({ where: { id: payslipId } });
    await refreshRunTotals(tx, runId);
    await recordAudit(ctx, { action: "UPDATE", entity: "PayrollRun", entityId: runId, summary: `Left ${slip.employee.firstName} ${slip.employee.lastName} out of ${run.period.name}` }, tx);
    return { id: runId };
  });
}

/** Charge one payslip's cost to a job. Survives recalculation; fixed once the run is approved. */
export async function setPayslipJob(ctx: TenantContext, input: PayslipJobInput) {
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, input.id);
    mustBe(run, "DRAFT");
    const slip = await tx.payslip.findFirst({ where: { id: input.payslipId, runId: run.id }, include: { employee: { select: { firstName: true, lastName: true } } } });
    if (!slip) throw new NotFoundError("Payslip");
    const jobId = nullable(input.jobId);
    await assertJobs(tx, ctx, [jobId]);
    await tx.payslip.update({ where: { id: slip.id }, data: { jobId } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Payslip", entityId: slip.id, before: { jobId: slip.jobId }, after: { jobId }, summary: `Changed the job on ${slip.employee.firstName} ${slip.employee.lastName}'s payslip for ${run.period.name}` }, tx);
    return { id: run.id };
  });
}

/** A bonus, arrear or fine for this period only: a non-recurring component, then that employee is recalculated. */
export async function addOneOff(ctx: TenantContext, input: OneOffInput) {
  const component = await db.salaryComponent.findFirst({ where: { id: input.componentId, ...scope(ctx), isSystem: false, isActive: true } });
  if (!component) throw new NotFoundError("Component");
  await db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, input.runId);
    mustBe(run, "DRAFT");
    const employee = await tx.employee.findFirst({ where: { id: input.employeeId, ...scope(ctx) }, select: { id: true } });
    if (!employee) throw new NotFoundError("Employee");
    await tx.employeeSalaryComponent.create({
      data: { employeeId: employee.id, componentId: component.id, calcType: "FIXED", value: decimalString(input.amount), isRecurring: false, effectiveFrom: run.period.startDate, effectiveTo: run.period.endDate, note: nullable(input.note) },
    });
    await recordAudit(ctx, { action: "CREATE", entity: "EmployeeSalaryComponent", entityId: employee.id, after: input, summary: `Added ${component.name} of ${input.amount} for ${run.period.name}` }, tx);
  });
  return recalculateRun(ctx, input.runId, input.employeeId);
}

export async function removeOneOff(ctx: TenantContext, runId: string, oneOffId: string) {
  const employeeId = await db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, runId);
    mustBe(run, "DRAFT");
    const row = await tx.employeeSalaryComponent.findFirst({ where: { id: oneOffId, isRecurring: false, employee: scope(ctx) }, include: { component: { select: { name: true } } } });
    if (!row) throw new NotFoundError("One-off item");
    await tx.employeeSalaryComponent.delete({ where: { id: oneOffId } });
    await recordAudit(ctx, { action: "DELETE", entity: "EmployeeSalaryComponent", entityId: oneOffId, before: row, summary: `Removed ${row.component.name} from ${run.period.name}` }, tx);
    return row.employeeId;
  });
  return recalculateRun(ctx, runId, employeeId);
}

export async function approveRun(ctx: TenantContext, runId: string) {
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, runId);
    mustBe(run, "DRAFT");
    if (!(await tx.payslip.count({ where: { runId } }))) throw new ConflictError("This run has no payslips.");
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "APPROVED", approvedById: ctx.userId, approvedAt: new Date() } });
    await tx.payslip.updateMany({ where: { runId }, data: { status: "APPROVED" } });
    await syncPeriodStatus(tx, run.periodId);
    await recordAudit(ctx, { action: "APPROVE", entity: "PayrollRun", entityId: runId, summary: `Approved payroll for ${run.period.name}` }, tx);
    return { id: runId };
  });
}

export async function reopenRun(ctx: TenantContext, runId: string) {
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, runId);
    mustBe(run, "APPROVED");
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "DRAFT", approvedById: null, approvedAt: null } });
    await tx.payslip.updateMany({ where: { runId }, data: { status: "DRAFT" } });
    await syncPeriodStatus(tx, run.periodId);
    await recordAudit(ctx, { action: "UPDATE", entity: "PayrollRun", entityId: runId, summary: `Sent payroll for ${run.period.name} back to draft` }, tx);
    return { id: runId };
  });
}

/** Post an approved run: one journal for the period, and each loan recovery is recorded against its loan. */
export async function postRun(ctx: TenantContext, runId: string) {
  return db.$transaction(
    async (tx) => {
      const run = await lockRun(tx, ctx, runId);
      mustBe(run, "APPROVED");
      const { accounts } = await payrollAccounts(ctx, tx);
      const slips = await tx.payslip.findMany({ where: { runId }, include: { lines: true } });

      const loanLines = slips.flatMap((s) => s.lines.filter((l) => l.role === "LOAN" && l.loanId).map((l) => ({ slipId: s.id, loanId: l.loanId!, amount: D(l.amount) })));
      const loanIds = [...new Set(loanLines.map((l) => l.loanId))];
      if (loanIds.length) await tx.$queryRaw`SELECT "id" FROM "employee_loan" WHERE "id" IN (${Prisma.join(loanIds)}) FOR UPDATE`;
      const loans = new Map((await tx.employeeLoan.findMany({ where: { id: { in: loanIds } } })).map((l) => [l.id, { ...l, left: D(l.balance) }]));
      for (const ll of loanLines) {
        const loan = loans.get(ll.loanId);
        if (!loan || loan.status !== "ACTIVE" || ll.amount.greaterThan(loan.left)) throw new ConflictError(`Loan ${loan?.number ?? ""} changed since this run was calculated. Reopen the run and recalculate.`);
        loan.left = loan.left.minus(ll.amount);
      }

      const lines = buildPayrollLines({
        memo: `Payroll ${run.period.name}`,
        accounts,
        slips: slips.map((s) => ({ employeeId: s.employeeId, jobId: s.jobId, netPay: s.netPay.toString(), lines: s.lines.map((l) => ({ role: l.role.toLowerCase() as LineRole, kind: l.kind, amount: l.amount.toString(), ledgerAccountId: l.ledgerAccountId })) })),
      });
      const posted = await postJournal(tx, ctx, { date: run.period.endDate, source: "PAYROLL", sourceType: "PayrollRun", sourceId: runId, memo: `Payroll ${run.period.name}`, lines });

      for (const ll of loanLines) {
        const loan = loans.get(ll.loanId)!;
        const fresh = await tx.employeeLoan.findUniqueOrThrow({ where: { id: ll.loanId }, select: { balance: true } });
        const after = D(fresh.balance).minus(ll.amount);
        await tx.loanInstallment.create({ data: { loanId: ll.loanId, payslipId: ll.slipId, date: run.period.endDate, amount: toDbString(ll.amount), balanceAfter: toDbString(after) } });
        await tx.employeeLoan.update({ where: { id: ll.loanId }, data: { balance: toDbString(after), status: after.isZero() ? "SETTLED" : loan.status } });
      }

      await tx.payrollRun.update({ where: { id: runId }, data: { status: "POSTED", postedAt: new Date(), journalEntryId: posted.id } });
      await tx.payslip.updateMany({ where: { runId }, data: { status: "POSTED" } });
      await syncPeriodStatus(tx, run.periodId);
      await recordAudit(ctx, { action: "POST", entity: "PayrollRun", entityId: runId, after: { journal: posted.entryNo, net: run.totalNet.toString() }, summary: `Posted payroll for ${run.period.name} (${posted.entryNo})` }, tx);
      return { id: runId, entryNo: posted.entryNo };
    },
    { timeout: 60_000 },
  );
}

/** Void a posted run: reverse its journal and give back every loan recovery it made. */
export async function voidRun(ctx: TenantContext, runId: string, reason: string) {
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, runId);
    mustBe(run, "POSTED");
    if (await tx.payslip.count({ where: { runId, status: "PAID" } })) throw new ConflictError("Some salaries in this run are paid. Void those payments first.");
    if (run.journalEntryId) await reverseJournal(tx, ctx, run.journalEntryId, { memo: `Void payroll ${run.period.name}: ${reason}` });
    const installments = await tx.loanInstallment.findMany({ where: { payslip: { runId } } });
    for (const inst of installments) {
      const loan = await tx.employeeLoan.findUniqueOrThrow({ where: { id: inst.loanId } });
      await tx.employeeLoan.update({ where: { id: loan.id }, data: { balance: toDbString(D(loan.balance).plus(inst.amount)), status: loan.status === "SETTLED" ? "ACTIVE" : loan.status } });
      await tx.loanInstallment.delete({ where: { id: inst.id } });
    }
    await tx.payrollRun.update({ where: { id: runId }, data: { status: "VOID", voidedAt: new Date(), note: reason } });
    await syncPeriodStatus(tx, run.periodId);
    await recordAudit(ctx, { action: "VOID", entity: "PayrollRun", entityId: runId, summary: `Voided payroll for ${run.period.name}: ${reason}` }, tx);
    return { id: runId };
  });
}

/** Throw away a run that never reached the ledger. */
export async function discardRun(ctx: TenantContext, runId: string) {
  return db.$transaction(async (tx) => {
    const run = await lockRun(tx, ctx, runId);
    mustBe(run, "DRAFT", "APPROVED");
    await tx.payrollRun.delete({ where: { id: runId } });
    await syncPeriodStatus(tx, run.periodId);
    await recordAudit(ctx, { action: "DELETE", entity: "PayrollRun", entityId: runId, summary: `Discarded the ${run.status.toLowerCase()} payroll for ${run.period.name}` }, tx);
    return { id: runId, periodId: run.periodId };
  });
}
