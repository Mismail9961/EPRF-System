import "server-only";

import { D, type Decimal, toDbString } from "@/lib/money";
import { type ComponentInput, PERIODS_PER_YEAR, calculatePayslip, workingDaysFor } from "@/lib/payroll";
import type { Tx } from "@/server/services/ledger";
import { type TenantContext, scope } from "@/server/tenant";

import { SYSTEM_COMPONENTS, payrollAccounts, slabsFor } from "./setup";

const DAY = 86_400_000;
const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY) + 1;

type Period = { id: string; startDate: Date; endDate: Date };

/** Who a period pays: employed at some point in it, active (or terminated during it), at the company's frequency. */
export function payableEmployeesWhere(ctx: TenantContext, period: Period, frequency: "MONTHLY" | "FORTNIGHTLY" | "WEEKLY") {
  return {
    ...scope(ctx),
    payFrequency: frequency,
    joiningDate: { lte: period.endDate },
    OR: [
      { status: "ACTIVE" as const, OR: [{ leavingDate: null }, { leavingDate: { gte: period.startDate } }] },
      { status: "TERMINATED" as const, leavingDate: { gte: period.startDate } },
    ],
  };
}

/**
 * Calculate payslips for a period, ready to write. Every line carries the
 * account it will post to, so approving and posting never re-derive anything.
 */
export async function calculateSlips(tx: Tx, ctx: TenantContext, period: Period, employeeIds?: string[]) {
  const { settings: s, accounts } = await payrollAccounts(ctx, tx);
  const [slabs, system, employees] = await Promise.all([
    slabsFor(ctx, tx, period.endDate),
    tx.salaryComponent.findMany({ where: { ...scope(ctx), isSystem: true }, select: { id: true, name: true, ledgerAccountId: true } }),
    tx.employee.findMany({
      where: { ...payableEmployeesWhere(ctx, period, s.payFrequency), ...(employeeIds ? { id: { in: employeeIds } } : {}) },
      orderBy: { code: "asc" },
      include: {
        salaryComponents: { where: { effectiveFrom: { lte: period.endDate }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: period.startDate } }] }, include: { component: true } },
        loans: { where: { status: "ACTIVE", startDate: { lte: period.endDate }, balance: { gt: 0 } }, orderBy: { startDate: "asc" } },
      },
    }),
  ]);
  const sys = (name: string) => system.find((c) => c.name === name);
  const attendance = await tx.attendance.findMany({
    where: { ...scope(ctx), date: { gte: period.startDate, lte: period.endDate }, employeeId: { in: employees.map((e) => e.id) } },
    select: { employeeId: true, status: true, overtimeHours: true, leaveType: { select: { isPaid: true } } },
  });

  const periodDays = days(period.startDate, period.endDate);
  const workingDays = workingDaysFor(s.payFrequency, s.workingDaysPerMonth);

  return employees.map((e) => {
    const from = e.joiningDate > period.startDate ? e.joiningDate : period.startDate;
    const to = e.leavingDate && e.leavingDate < period.endDate ? e.leavingDate : period.endDate;
    const employedDays = Math.max(0, days(from, to));

    const mine = attendance.filter((a) => a.employeeId === e.id);
    const count = (st: string) => mine.filter((a) => a.status === st).length;
    const att = {
      absent: count("ABSENT"),
      halfDays: count("HALF_DAY"),
      late: count("LATE"),
      unpaidLeave: mine.filter((a) => a.status === "LEAVE" && a.leaveType && !a.leaveType.isPaid).length,
      overtimeHours: mine.reduce((sum, a) => sum.plus(a.overtimeHours), D(0)),
    };

    const escs = e.salaryComponents.filter((c) => !c.isRecurring || c.component.isActive);
    const comps: ComponentInput[] = escs.map((c) => ({
      componentId: c.id,
      name: c.isRecurring ? c.component.name : c.note ? `${c.component.name} (${c.note})` : c.component.name,
      kind: c.component.kind,
      calcType: c.calcType,
      value: c.value.toString(),
      isTaxable: c.component.isTaxable,
      affectsOvertime: c.component.affectsOvertime,
      sortOrder: c.component.sortOrder,
    }));
    const ownPf = escs.some((c) => c.component.ledgerAccountId && c.component.ledgerAccountId === accounts.pf);

    const out = calculatePayslip({
      basic: e.basicSalary.toString(),
      periodsPerYear: PERIODS_PER_YEAR[s.payFrequency],
      workingDays,
      hoursPerDay: s.workingHoursPerDay.toString(),
      daysInPeriod: periodDays,
      employedDays,
      attendance: att,
      rules: { halfDayFactor: s.halfDayDeductionFactor.toString(), lateDaysPerAbsent: s.lateDaysPerAbsent, overtimeMultiplier: s.overtimeMultiplier.toString() },
      components: comps,
      pfPercent: ownPf ? "0" : s.providentFundPercent.toString(),
      taxSlabs: slabs,
      loans: e.loans.map((l) => ({ loanId: l.id, installment: l.installmentAmount.toString(), balance: l.balance.toString() })),
    });

    const esc = new Map(escs.map((c) => [c.id, c]));
    const lines = out.lines.map((l, i) => {
      const c = l.componentId ? esc.get(l.componentId) : undefined;
      const loan = l.loanId ? e.loans.find((x) => x.id === l.loanId) : undefined;
      const role = l.role.toUpperCase() as "BASIC" | "COMPONENT" | "OVERTIME" | "ABSENCE" | "PF" | "TAX" | "LOAN";
      const componentId =
        role === "COMPONENT" ? (c?.componentId ?? null)
        : role === "OVERTIME" ? (sys(SYSTEM_COMPONENTS.OVERTIME)?.id ?? null)
        : role === "TAX" ? (sys(SYSTEM_COMPONENTS.TAX)?.id ?? null)
        : role === "LOAN" ? (sys(SYSTEM_COMPONENTS.LOAN)?.id ?? null)
        : role === "ABSENCE" ? (sys(SYSTEM_COMPONENTS.ABSENCE)?.id ?? null)
        : null;
      const ledgerAccountId =
        role === "COMPONENT" ? (c?.component.ledgerAccountId ?? accounts.expense)
        : role === "OVERTIME" ? (sys(SYSTEM_COMPONENTS.OVERTIME)?.ledgerAccountId ?? accounts.expense)
        : role === "TAX" ? accounts.tax
        : role === "PF" ? accounts.pf
        : role === "LOAN" ? (loan?.ledgerAccountId ?? accounts.loan)
        : accounts.expense;
      return { componentId, name: l.name, kind: l.kind, role, amount: toDbString(l.amount), ledgerAccountId, loanId: l.loanId ?? null, sortOrder: i };
    });

    return {
      employeeId: e.id,
      basic: toDbString(out.basic),
      totalAdditions: toDbString(out.totalAdditions),
      totalDeductions: toDbString(out.totalDeductions),
      grossPay: toDbString(out.grossPay),
      netPay: toDbString(out.netPay),
      daysInPeriod: periodDays,
      daysWorked: out.daysWorked.toFixed(2),
      daysAbsent: D(att.absent).plus(D(att.halfDays).times(s.halfDayDeductionFactor.toString())).toFixed(2),
      unpaidLeaveDays: D(att.unpaidLeave).toFixed(2),
      overtimeHours: att.overtimeHours.toFixed(2),
      lines,
    };
  });
}

export type CalculatedSlip = Awaited<ReturnType<typeof calculateSlips>>[number];

export async function writeSlips(tx: Tx, ctx: TenantContext, runId: string, slips: CalculatedSlip[], jobs: ReadonlyMap<string, string | null> = new Map()) {
  for (const { lines, ...slip } of slips) {
    await tx.payslip.create({ data: { ...slip, organizationId: ctx.organizationId, runId, jobId: jobs.get(slip.employeeId) ?? null, lines: { createMany: { data: lines } } } });
  }
}

/** Run totals always come from its payslips. */
export async function refreshRunTotals(tx: Tx, runId: string) {
  const agg = await tx.payslip.aggregate({ where: { runId }, _sum: { grossPay: true, totalAdditions: true, totalDeductions: true, netPay: true }, _count: true });
  const z = (v: Decimal | { toString(): string } | null) => toDbString(D(v?.toString() ?? 0));
  await tx.payrollRun.update({
    where: { id: runId },
    data: { totalGross: z(agg._sum.grossPay), totalAdditions: z(agg._sum.totalAdditions), totalDeductions: z(agg._sum.totalDeductions), totalNet: z(agg._sum.netPay), employeeCount: agg._count },
  });
}
